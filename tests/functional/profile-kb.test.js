const { test, before, after } = require('node:test')
const assert = require('node:assert/strict')
const { USERS, startServer, stopServer, client, loginAs, logFor } = require('./helpers')

let request

before(async () => {
  await startServer()
  request = await loginAs(USERS.other)
})
after(stopServer)

test('GET /profile shows the current user profile and logs profile_view', async () => {
  const res = await request('GET', '/profile')
  assert.equal(res.status, 200)
  assert.match(res.text, /mmartin/)
  const entry = await logFor(res)
  assert.equal(entry.event_type, 'profile_view')
})

test('POST /profile updates display name and theme', async () => {
  const res = await request('POST', '/profile', { form: { display_name: 'Marie M.', theme: 'dark' } })
  assert.equal(res.status, 302)
  assert.equal(res.headers.get('location'), '/profile')
  const entry = await logFor(res)
  assert.equal(entry.event_type, 'profile_update')
  assert.equal(entry.body, '{"display_name":"Marie M.","theme":"dark"}')
  const page = await request('GET', '/profile')
  assert.match(page.text, /Marie M\./)
  assert.match(page.text, /data-bs-theme="dark"/)
})

test('POST /profile with empty values falls back to defaults', async () => {
  const res = await request('POST', '/profile', { form: {} })
  assert.equal(res.status, 302)
  const entry = await logFor(res)
  assert.equal(entry.body, '{}')
  const page = await request('GET', '/profile')
  assert.match(page.text, /data-bs-theme="light"/)
})

test('GET /profile requires authentication', async () => {
  const res = await client()('GET', '/profile')
  assert.equal(res.headers.get('location'), '/login')
})

test('GET /kb is redirected by the static handler to /kb/', async () => {
  const res = await request('GET', '/kb')
  assert.equal(res.status, 301)
  assert.equal(res.headers.get('location'), '/kb/')
})

test('GET /kb/ lists the knowledge base documents and logs kb_list', async () => {
  const res = await request('GET', '/kb/')
  assert.equal(res.status, 200)
  assert.match(res.text, /vpn-guide\.html/)
  const entry = await logFor(res)
  assert.equal(entry.event_type, 'kb_list')
})

test('GET /kb/<file>.html is served statically without authentication', async () => {
  const res = await client()('GET', '/kb/vpn-guide.html')
  assert.equal(res.status, 200)
})

test('GET /kb/view renders a document and logs kb_view', async () => {
  const res = await request('GET', '/kb/view?doc=vpn-guide.html')
  assert.equal(res.status, 200)
  const entry = await logFor(res)
  assert.equal(entry.event_type, 'kb_view')
  assert.equal(entry.query, '{"doc":"vpn-guide.html"}')
})

test('GET /kb/view returns 404 for a missing document and logs not_found', async () => {
  const res = await request('GET', '/kb/view?doc=missing.html')
  assert.equal(res.status, 404)
  const entry = await logFor(res)
  assert.equal(entry.event_type, 'not_found')
  assert.equal(entry.route, '/kb/view')
})

test('GET /kb/view logs decoded traversal sequences in query and raw ones in url', async () => {
  const res = await request('GET', '/kb/view?doc=..%2F..%2Fpackage.json')
  assert.equal(res.status, 200)
  const entry = await logFor(res)
  assert.equal(entry.query, '{"doc":"../../package.json"}')
  assert.equal(entry.url, '/kb/view?doc=..%2F..%2Fpackage.json')
})

test('GET /kb/view without a document parameter is a server error', async () => {
  const res = await request('GET', '/kb/view')
  assert.equal(res.status, 500)
  const entry = await logFor(res)
  assert.equal(entry.event_type, 'server_error')
  assert.equal(entry.route, '/kb/view')
})
