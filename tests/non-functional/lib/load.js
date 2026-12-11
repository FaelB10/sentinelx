const PATHS = ['/dashboard', '/tickets', '/tickets/1', '/tickets/2', '/tickets?status=open&sort=priority&dir=desc', '/kb/', '/kb/view?doc=vpn-guide.html', '/profile']

function percentile (sorted, p) {
  if (!sorted.length) return 0
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)
  return sorted[Math.max(0, index)]
}

function summarize (latencies, errors, seconds) {
  const sorted = Float64Array.from(latencies).sort()
  const total = sorted.length
  const sum = sorted.reduce((a, b) => a + b, 0)
  return {
    requests: total,
    errors,
    rps: Number((total / seconds).toFixed(1)),
    mean_ms: Number((total ? sum / total : 0).toFixed(2)),
    p50_ms: Number(percentile(sorted, 50).toFixed(2)),
    p95_ms: Number(percentile(sorted, 95).toFixed(2)),
    p99_ms: Number(percentile(sorted, 99).toFixed(2)),
    max_ms: Number((total ? sorted[total - 1] : 0).toFixed(2))
  }
}

async function login (target, email, password) {
  const res = await fetch(target + '/login', {
    method: 'POST',
    redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'SentinelX-Load/1.0' },
    body: new URLSearchParams({ email, password }).toString()
  })
  await res.text()
  return res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ')
}

async function runLoad ({ target, concurrency, duration, email = 'jdupont@supportdesk.local', password = 'User_123', paths = PATHS }) {
  const cookie = await login(target, email, password)
  const latencies = []
  let errors = 0
  const deadline = Date.now() + duration * 1000
  const started = process.hrtime.bigint()

  async function worker (offset) {
    let i = offset
    while (Date.now() < deadline) {
      const url = target + paths[i++ % paths.length]
      const t0 = process.hrtime.bigint()
      try {
        const res = await fetch(url, { redirect: 'manual', headers: { cookie, 'user-agent': 'SentinelX-Load/1.0' } })
        await res.arrayBuffer()
        if (res.status !== 200) errors++
      } catch (_) {
        errors++
      }
      latencies.push(Number(process.hrtime.bigint() - t0) / 1e6)
    }
  }

  await Promise.all(Array.from({ length: concurrency }, (_, i) => worker(i)))
  const seconds = Number(process.hrtime.bigint() - started) / 1e9
  return summarize(latencies, errors, seconds)
}

module.exports = { runLoad, summarize, percentile }
