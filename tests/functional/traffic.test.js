const { test, before, after } = require('node:test')
const assert = require('node:assert/strict')
const { startServer, stopServer, readLogs, assertSchema } = require('./helpers')
const { runTraffic, USER_AGENT } = require('../traffic/traffic')

const SUSPICIOUS_EVENTS = ['auth_failure', 'unauthenticated_access', 'access_denied', 'not_found', 'server_error', 'admin_fetch']

let baseUrl
let report
let logs

before(async () => {
  baseUrl = await startServer()
  report = await runTraffic({ target: baseUrl, users: 10, rate: 40, duration: 8, seed: 42, quiet: true })
  await new Promise(resolve => setTimeout(resolve, 200))
  logs = readLogs().filter(entry => entry.user_agent === USER_AGENT)
})
after(stopServer)

test('reference traffic reaches every account and the configured rate', () => {
  assert.equal(report.params.users, 10)
  assert.ok(report.logins >= 10)
  assert.ok(report.requests > 150)
  assert.ok(report.achieved_rate > 20)
  assert.equal(report.networkErrors, 0)
})

test('reference traffic gets only expected responses', () => {
  assert.deepEqual(report.unexpected, [])
  for (const status of Object.keys(report.byStatus)) assert.ok(['200', '302'].includes(status), `unexpected status ${status}`)
})

test('reference traffic covers the main user journeys', () => {
  for (const event of ['auth_success', 'dashboard_view', 'ticket_list', 'ticket_view', 'ticket_search', 'kb_view', 'logout']) {
    assert.ok(logs.some(entry => entry.event_type === event), `no ${event} produced`)
  }
})

test('reference traffic produces no suspicious event', () => {
  assert.ok(logs.length > 150)
  for (const entry of logs) {
    assertSchema(entry)
    assert.ok(!SUSPICIOUS_EVENTS.includes(entry.event_type), `suspicious ${entry.event_type} on ${entry.url}`)
    if (entry.event_type === 'ticket_export') assert.equal(entry.is_owner, true, `foreign ticket export on ${entry.url}`)
    assert.ok(entry.level === 'INFO', `${entry.level} on ${entry.url}`)
  }
})

test('reference traffic uses one stable source address per account', () => {
  const ipsByUser = new Map()
  for (const entry of logs.filter(e => e.user !== 'anonymous')) {
    if (!ipsByUser.has(entry.user)) ipsByUser.set(entry.user, new Set())
    ipsByUser.get(entry.user).add(entry.source_ip)
  }
  assert.equal(ipsByUser.size, 10)
  for (const [user, ips] of ipsByUser) assert.equal(ips.size, 1, `${user} used several source addresses`)
  for (const entry of logs) assert.match(entry.source_ip, /^198\.51\.100\.(2[1-9]|30)$/)
})
