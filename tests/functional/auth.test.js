const { test, before, after } = require('node:test')
const assert = require('node:assert/strict')
const { USERS, startServer, stopServer, client, loginAs, logFor } = require('./helpers')

before(startServer)
after(stopServer)

test('GET / redirects to the login page', async () => {
  const res = await client()('GET', '/')
  assert.equal(res.status, 302)
  assert.equal(res.headers.get('location'), '/login')
  const entry = await logFor(res)
  assert.equal(entry.event_type, 'http_request')
})

test('GET /login renders the login form', async () => {
  const res = await client()('GET', '/login')
  assert.equal(res.status, 200)
  assert.match(res.text, /action="\/login"/)
})

test('GET /login with error flag still renders the form', async () => {
  const res = await client()('GET', '/login?error=1')
  assert.equal(res.status, 200)
  const entry = await logFor(res)
  assert.equal(entry.query, '{"error":"1"}')
  assert.equal(entry.url, '/login?error=1')
})

test('POST /login with valid credentials opens a session and logs auth_success', async () => {
  const res = await client()('POST', '/login', { form: { email: USERS.user.email, password: USERS.user.password } })
  assert.equal(res.status, 302)
  assert.equal(res.headers.get('location'), '/dashboard')
  assert.ok(res.headers.get('set-cookie'))
  const entry = await logFor(res)
  assert.equal(entry.event_type, 'auth_success')
  assert.equal(entry.level, 'INFO')
  assert.equal(entry.user, USERS.user.username)
  assert.equal(entry.role, 'user')
  assert.equal(entry.login_identifier, USERS.user.email)
})

test('POST /login with a wrong password logs auth_failure without leaking the password', async () => {
  const res = await client()('POST', '/login', { form: { email: USERS.admin.email, password: 'NotThePassword' } })
  assert.equal(res.status, 302)
  assert.equal(res.headers.get('location'), '/login?error=1')
  const entry = await logFor(res)
  assert.equal(entry.event_type, 'auth_failure')
  assert.equal(entry.level, 'WARN')
  assert.equal(entry.user, 'anonymous')
  assert.equal(entry.login_identifier, USERS.admin.email)
  assert.equal(entry.message, 'Login failed: invalid_password')
  assert.equal(entry.status_code, 302)
  assert.doesNotMatch(entry.body, /NotThePassword/)
  assert.equal(entry.body, '{"email":"admin@supportdesk.local","password":"[REDACTED]"}')
})

test('POST /login with an unknown account logs unknown_user', async () => {
  const res = await client()('POST', '/login', { form: { email: 'ghost@supportdesk.local', password: 'x' } })
  const entry = await logFor(res)
  assert.equal(entry.event_type, 'auth_failure')
  assert.equal(entry.message, 'Login failed: unknown_user')
  assert.equal(entry.login_identifier, 'ghost@supportdesk.local')
})

test('POST /login uses X-Forwarded-For as source_ip and keeps the socket address', async () => {
  const res = await client()('POST', '/login', { form: { email: 'a@b.c', password: 'x' }, headers: { 'X-Forwarded-For': '203.0.113.42' } })
  const entry = await logFor(res)
  assert.equal(entry.source_ip, '203.0.113.42')
  assert.equal(entry.x_forwarded_for, '203.0.113.42')
  assert.equal(entry.remote_addr, '127.0.0.1')
})

test('GET /login when already authenticated redirects to the dashboard', async () => {
  const request = await loginAs(USERS.user)
  const res = await request('GET', '/login')
  assert.equal(res.status, 302)
  assert.equal(res.headers.get('location'), '/dashboard')
})

test('GET /logout destroys the session and logs the user who left', async () => {
  const request = await loginAs(USERS.user)
  const res = await request('GET', '/logout')
  assert.equal(res.status, 302)
  assert.equal(res.headers.get('location'), '/login')
  const entry = await logFor(res)
  assert.equal(entry.event_type, 'logout')
  assert.equal(entry.user, USERS.user.username)
  const after = await request('GET', '/dashboard')
  assert.equal(after.headers.get('location'), '/login')
})

test('GET /dashboard without session logs unauthenticated_access', async () => {
  const res = await client()('GET', '/dashboard')
  assert.equal(res.status, 302)
  assert.equal(res.headers.get('location'), '/login')
  const entry = await logFor(res)
  assert.equal(entry.event_type, 'unauthenticated_access')
  assert.equal(entry.user, 'anonymous')
  assert.equal(entry.level, 'WARN')
})

test('GET /dashboard renders statistics and logs dashboard_view', async () => {
  const request = await loginAs(USERS.user)
  const res = await request('GET', '/dashboard')
  assert.equal(res.status, 200)
  const entry = await logFor(res)
  assert.equal(entry.event_type, 'dashboard_view')
  assert.equal(entry.route, '/dashboard')
})
