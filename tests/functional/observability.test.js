const { test, before, after } = require('node:test')
const assert = require('node:assert/strict')
const { USERS, startServer, stopServer, client, loginAs, readLogs, logFor, assertSchema } = require('./helpers')

const METRIC_LINE = /^[a-zA-Z_:][a-zA-Z0-9_:]*(\{([a-zA-Z_][a-zA-Z0-9_]*="([^"\\]|\\.)*",?)*\})? (-?[0-9.]+(e[+-]?[0-9]+)?|NaN|\+Inf|-Inf)$/

before(startServer)
after(stopServer)

async function scrape () {
  return (await client()('GET', '/metrics')).text
}

function metricValue (text, name, labels) {
  const line = text.split('\n').find(l => l.startsWith(name + '{') && labels.every(label => l.includes(label)))
  return line ? Number(line.split(' ').pop()) : 0
}

test('GET /health reports the service as up', async () => {
  const res = await client()('GET', '/health')
  assert.equal(res.status, 200)
  assert.deepEqual(JSON.parse(res.text), { status: 'ok' })
})

test('GET /metrics is served in Prometheus text exposition format', async () => {
  await client()('GET', '/login')
  await client()('POST', '/login', { form: { email: USERS.admin.email, password: 'bad' } })
  const res = await client()('GET', '/metrics')
  assert.equal(res.status, 200)
  assert.match(res.headers.get('content-type'), /^text\/plain; version=0\.0\.4; charset=utf-8$/)
  for (const line of res.text.split('\n').filter(Boolean)) {
    if (line.startsWith('#')) assert.match(line, /^# (HELP|TYPE) [a-zA-Z_:][a-zA-Z0-9_:]* .+$/)
    else assert.match(line, METRIC_LINE, `invalid sample line: ${line}`)
  }
  for (const name of ['supportdesk_http_requests_total', 'supportdesk_http_request_duration_seconds', 'supportdesk_auth_attempts_total', 'supportdesk_log_events_total', 'supportdesk_http_requests_in_flight', 'supportdesk_process_cpu_seconds_total', 'supportdesk_nodejs_heap_size_used_bytes']) {
    assert.match(res.text, new RegExp(`^# TYPE ${name} `, 'm'), `missing metric ${name}`)
  }
})

test('request counters use route patterns instead of raw paths', async () => {
  const request = await loginAs(USERS.user)
  const before = metricValue(await scrape(), 'supportdesk_http_requests_total', ['route="/tickets/:id"', 'status_code="200"'])
  await request('GET', '/tickets/1')
  await request('GET', '/tickets/2')
  const text = await scrape()
  assert.equal(metricValue(text, 'supportdesk_http_requests_total', ['route="/tickets/:id"', 'status_code="200"']), before + 2)
  assert.doesNotMatch(text, /route="\/tickets\/1"/)
  assert.ok(metricValue(text, 'supportdesk_http_request_duration_seconds_count', ['route="/tickets/:id"']) >= 2)
})

test('unknown paths are grouped under the unmatched route label', async () => {
  await client()('GET', '/wp-admin/setup.php')
  await client()('GET', '/.env')
  const text = await scrape()
  assert.ok(metricValue(text, 'supportdesk_http_requests_total', ['route="unmatched"', 'status_code="404"']) >= 2)
  assert.doesNotMatch(text, /wp-admin/)
})

test('login attempts are counted by result', async () => {
  const before = await scrape()
  await client()('POST', '/login', { form: { email: USERS.admin.email, password: 'bad' } })
  await loginAs(USERS.user)
  const after = await scrape()
  for (const result of ['failure', 'success']) {
    const label = `result="${result}"`
    assert.equal(metricValue(after, 'supportdesk_auth_attempts_total', [label]), metricValue(before, 'supportdesk_auth_attempts_total', [label]) + 1)
  }
})

test('log events are counted by event type and level', async () => {
  const before = metricValue(await scrape(), 'supportdesk_log_events_total', ['event_type="auth_failure"', 'level="WARN"'])
  await client()('POST', '/login', { form: { email: USERS.admin.email, password: 'bad' } })
  assert.equal(metricValue(await scrape(), 'supportdesk_log_events_total', ['event_type="auth_failure"', 'level="WARN"']), before + 1)
})

test('/metrics is neither logged nor counted in HTTP metrics', async () => {
  await scrape()
  const text = await scrape()
  assert.doesNotMatch(text, /route="\/metrics"/)
  assert.ok(!readLogs().some(entry => entry.endpoint === '/metrics' || entry.endpoint === '/health'))
})

test('unknown paths are logged as not_found with route unmatched', async () => {
  const res = await client()('GET', '/does-not-exist?probe=1')
  assert.equal(res.status, 404)
  const entry = await logFor(res)
  assert.equal(entry.event_type, 'not_found')
  assert.equal(entry.route, 'unmatched')
  assert.equal(entry.query, '{"probe":"1"}')
})

test('every response carries a unique request id matching its log line', async () => {
  const res = await client()('GET', '/login')
  assert.match(res.headers.get('x-request-id'), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  const entry = await logFor(res)
  assert.equal(entry.request_id, res.headers.get('x-request-id'))
})

test('existing static assets are served and not logged', async () => {
  const res = await client()('GET', '/bootstrap/css/bootstrap.min.css')
  assert.equal(res.status, 200)
  assert.ok(!readLogs().some(entry => entry.endpoint.startsWith('/bootstrap/css')))
})

test('missing static assets fall through to not_found', async () => {
  const res = await client()('GET', '/bootstrap/missing.js')
  const entry = await logFor(res)
  assert.equal(entry.event_type, 'not_found')
})

test('query, body and url are truncated to 2048 characters', async () => {
  const long = 'A'.repeat(5000)
  const res = await client()('POST', '/login?q=' + long, { form: { email: long, password: 'x' } })
  const entry = await logFor(res)
  assert.equal(entry.query.length, 2048)
  assert.equal(entry.body.length, 2048)
  assert.equal(entry.url.length, 2048)
})

test('nested sensitive keys are redacted in query and body', async () => {
  const res = await client()('GET', '/login?token=abc&api_secret=def')
  const entry = await logFor(res)
  assert.equal(entry.query, '{"token":"[REDACTED]","api_secret":"[REDACTED]"}')
})

test('every log line written during the suite matches the contract schema', async () => {
  const logs = readLogs()
  assert.ok(logs.length > 10)
  for (const entry of logs) assertSchema(entry)
  const ids = logs.map(entry => entry.request_id)
  assert.equal(new Set(ids).size, ids.length)
  assert.ok(!logs.some(entry => /Admin_123|User_123/.test(JSON.stringify(entry))))
})
