const fs = require('fs')
const os = require('os')
const path = require('path')
const { spawn } = require('child_process')
const { runLoad } = require('./lib/load')

const ROOT = path.resolve(__dirname, '..', '..')
const APP = path.join(ROOT, 'app', 'app.js')
const STUB = path.join(__dirname, 'lib', 'no-instrumentation.js')
const LEVELS = (process.env.PERF_CONCURRENCY || '1,10,50').split(',').map(Number)
const DURATION = Number(process.env.PERF_DURATION || 20)
const WARMUP = Number(process.env.PERF_WARMUP || 5)
const RUNS = Number(process.env.PERF_RUNS || 3)
const METRIC_LINE = /^[a-zA-Z_:][a-zA-Z0-9_:]*(\{([a-zA-Z_][a-zA-Z0-9_]*="([^"\\]|\\.)*",?)*\})? (-?[0-9.]+(e[+-]?[0-9]+)?|NaN|\+Inf|-Inf)$/

function median (values) {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

async function startApp (port, instrumented, logFile) {
  const args = instrumented ? [APP] : ['--require', STUB, APP]
  const child = spawn(process.execPath, args, {
    env: { ...process.env, PORT: String(port), DB_PATH: ':memory:', LOG_FILE: logFile, NODE_ENV: 'production' },
    stdio: 'ignore'
  })
  const target = `http://127.0.0.1:${port}`
  for (let i = 0; i < 100; i++) {
    try {
      const res = await fetch(target + '/login')
      if (res.ok) return { child, target }
    } catch (_) {}
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  child.kill()
  throw new Error('Application did not start')
}

async function stopApp (child) {
  child.kill()
  await new Promise(resolve => child.once('exit', resolve))
}

async function scrapeDuringLoad (target, stop) {
  const samples = []
  while (!stop.done) {
    const t0 = process.hrtime.bigint()
    try {
      const res = await fetch(target + '/metrics')
      const text = await res.text()
      const valid = res.ok && text.split('\n').filter(l => l && !l.startsWith('#')).every(l => METRIC_LINE.test(l))
      samples.push({ ms: Number(process.hrtime.bigint() - t0) / 1e6, valid })
    } catch (_) {
      samples.push({ ms: 0, valid: false })
    }
    await new Promise(resolve => setTimeout(resolve, 1000))
  }
  return samples
}

function countLines (file) {
  if (!fs.existsSync(file)) return 0
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).length
}

async function measure (instrumented, concurrency, port) {
  const logFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sentinelx-perf-')), 'app.json')
  const { child, target } = await startApp(port, instrumented, logFile)
  try {
    await runLoad({ target, concurrency, duration: WARMUP })
    const before = countLines(logFile)
    const stop = { done: false }
    const scraping = instrumented ? scrapeDuringLoad(target, stop) : Promise.resolve([])
    const result = await runLoad({ target, concurrency, duration: DURATION })
    stop.done = true
    const scrapes = await scraping
    await new Promise(resolve => setTimeout(resolve, 500))
    const logged = countLines(logFile) - before - 1
    return {
      ...result,
      log_lines: instrumented ? logged : null,
      metrics_scrapes: instrumented ? scrapes.length : null,
      metrics_valid: instrumented ? scrapes.every(s => s.valid) : null,
      metrics_max_ms: instrumented ? Number(Math.max(...scrapes.map(s => s.ms)).toFixed(2)) : null
    }
  } finally {
    await stopApp(child)
  }
}

async function main () {
  const results = []
  let port = 3900
  for (const concurrency of LEVELS) {
    for (const instrumented of [false, true]) {
      const runs = []
      for (let r = 0; r < RUNS; r++) runs.push(await measure(instrumented, concurrency, port++))
      const best = runs.slice().sort((a, b) => a.p95_ms - b.p95_ms)[Math.floor(runs.length / 2)]
      const row = {
        variant: instrumented ? 'instrumented' : 'baseline',
        concurrency,
        runs: runs.length,
        rps: median(runs.map(r => r.rps)),
        p50_ms: median(runs.map(r => r.p50_ms)),
        p95_ms: median(runs.map(r => r.p95_ms)),
        p99_ms: median(runs.map(r => r.p99_ms)),
        errors: runs.reduce((sum, r) => sum + r.errors, 0),
        requests: runs.reduce((sum, r) => sum + r.requests, 0),
        log_lines: instrumented ? runs.reduce((sum, r) => sum + r.log_lines, 0) : null,
        metrics_scrapes: best.metrics_scrapes,
        metrics_valid: instrumented ? runs.every(r => r.metrics_valid) : null,
        metrics_max_ms: instrumented ? Math.max(...runs.map(r => r.metrics_max_ms)) : null
      }
      results.push(row)
      console.log(JSON.stringify(row))
    }
  }

  const report = {
    date: new Date().toISOString(),
    node: process.version,
    platform: `${os.type()} ${os.release()} ${os.arch()}`,
    cpu: os.cpus()[0].model,
    cpus: os.cpus().length,
    duration_s: DURATION,
    warmup_s: WARMUP,
    runs_per_point: RUNS,
    results
  }
  const out = path.join(__dirname, 'results', 'performance.json')
  fs.mkdirSync(path.dirname(out), { recursive: true })
  fs.writeFileSync(out, JSON.stringify(report, null, 2) + '\n')

  let failed = false
  for (const concurrency of LEVELS) {
    const base = results.find(r => r.concurrency === concurrency && r.variant === 'baseline')
    const inst = results.find(r => r.concurrency === concurrency && r.variant === 'instrumented')
    const overhead = ((inst.p95_ms - base.p95_ms) / base.p95_ms) * 100
    console.log(`concurrency=${concurrency} p95 baseline=${base.p95_ms}ms instrumented=${inst.p95_ms}ms overhead=${overhead.toFixed(1)}% rps ${base.rps} -> ${inst.rps}`)
    if (inst.errors || !inst.metrics_valid || inst.log_lines !== inst.requests) failed = true
  }
  console.log(`report written to ${path.relative(ROOT, out)}`)
  process.exitCode = failed ? 1 : 0
}

main().catch(err => {
  console.error(err)
  process.exitCode = 2
})
