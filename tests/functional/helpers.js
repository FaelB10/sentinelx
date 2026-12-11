const fs = require('fs')
const os = require('os')
const path = require('path')
const { once } = require('events')
const assert = require('node:assert/strict')

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'supportdesk-test-'))
process.env.DB_PATH = ':memory:'
process.env.LOG_FILE = path.join(tmpDir, 'app.json')
process.env.SESSION_SECRET = 'test-secret'

const app = require('../../app/app')

const USERS = {
  admin: { email: 'admin@supportdesk.local', password: 'Admin_123', username: 'admin' },
  user: { email: 'jdupont@supportdesk.local', password: 'User_123', username: 'jdupont' },
  other: { email: 'mmartin@supportdesk.local', password: 'User_123', username: 'mmartin' }
}

const EVENT_TYPES = [
  'auth_success', 'auth_failure', 'logout', 'unauthenticated_access', 'access_denied', 'not_found',
  'server_error', 'dashboard_view', 'ticket_list', 'ticket_search', 'ticket_view', 'ticket_export',
  'ticket_comment', 'profile_view', 'profile_update', 'kb_list', 'kb_view', 'admin_view', 'admin_fetch',
  'http_request'
]

const REQUIRED_FIELDS = {
  timestamp: 'string',
  level: 'string',
  event_type: 'string',
  service: 'string',
  request_id: 'string',
  source_ip: 'string',
  user: 'string',
  role: 'string',
  method: 'string',
  endpoint: 'string',
  route: 'string',
  url: 'string',
  status_code: 'number',
  duration_ms: 'number',
  message: 'string',
  query: 'string',
  body: 'string',
  user_agent: 'string',
  remote_addr: 'string',
  x_forwarded_for: 'string'
}

const OPTIONAL_FIELDS = {
  login_identifier: 'string',
  resource_id: 'string',
  resource_owner: 'string',
  is_owner: 'boolean'
}

let server
let baseUrl

async function startServer () {
  server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  baseUrl = `http://127.0.0.1:${server.address().port}`
  return baseUrl
}

async function stopServer () {
  server.closeAllConnections()
  await new Promise(resolve => server.close(resolve))
}

function client () {
  let cookie = ''
  return async function request (method, url, { form, headers = {} } = {}) {
    const init = { method, redirect: 'manual', headers: { ...headers } }
    if (cookie) init.headers.cookie = cookie
    if (form) {
      init.headers['content-type'] = 'application/x-www-form-urlencoded'
      init.body = new URLSearchParams(form).toString()
    }
    const res = await fetch(baseUrl + url, init)
    const setCookie = res.headers.getSetCookie()
    if (setCookie.length) cookie = setCookie.map(c => c.split(';')[0]).join('; ')
    return { status: res.status, headers: res.headers, text: await res.text() }
  }
}

async function loginAs (account) {
  const request = client()
  const res = await request('POST', '/login', { form: { email: account.email, password: account.password } })
  assert.equal(res.headers.get('location'), '/dashboard')
  return request
}

function readLogs () {
  if (!fs.existsSync(process.env.LOG_FILE)) return []
  const entries = []
  for (const line of fs.readFileSync(process.env.LOG_FILE, 'utf8').split('\n')) {
    if (!line) continue
    try { entries.push(JSON.parse(line)) } catch (_) {}
  }
  return entries
}

async function waitForLog (predicate, timeout = 2000) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    const found = readLogs().find(predicate)
    if (found) return found
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  throw new Error('Expected log entry was not written')
}

function logFor (res) {
  const id = res.headers.get('x-request-id')
  return waitForLog(entry => entry.request_id === id)
}

function assertSchema (entry) {
  for (const [field, type] of Object.entries(REQUIRED_FIELDS)) {
    assert.equal(typeof entry[field], type, `field ${field} must be a ${type}`)
  }
  for (const [field, value] of Object.entries(entry)) {
    assert.ok(field in REQUIRED_FIELDS || field in OPTIONAL_FIELDS, `unexpected field ${field}`)
    if (field in OPTIONAL_FIELDS) assert.equal(typeof value, OPTIONAL_FIELDS[field], `field ${field} must be a ${OPTIONAL_FIELDS[field]}`)
  }
  assert.match(entry.timestamp, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
  assert.ok(['INFO', 'WARN', 'ERROR'].includes(entry.level))
  assert.equal(entry.service, 'supportdesk')
  assert.ok(EVENT_TYPES.includes(entry.event_type), `unknown event_type ${entry.event_type}`)
  assert.ok(Number.isInteger(entry.duration_ms))
  assert.ok(Number.isInteger(entry.status_code))
  for (const field of ['query', 'body']) {
    if (entry[field].length < 2048) assert.doesNotThrow(() => JSON.parse(entry[field]), `${field} must be serialized JSON`)
  }
}

module.exports = { USERS, EVENT_TYPES, startServer, stopServer, client, loginAs, readLogs, waitForLog, logFor, assertSchema }
