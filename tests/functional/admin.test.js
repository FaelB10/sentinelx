const { test, before, after } = require('node:test')
const assert = require('node:assert/strict')
const { USERS, startServer, stopServer, client, loginAs, logFor } = require('./helpers')

let baseUrl
let admin

before(async () => {
  baseUrl = await startServer()
  admin = await loginAs(USERS.admin)
})
after(stopServer)

test('GET /admin is forbidden to a regular user and logs access_denied', async () => {
  const request = await loginAs(USERS.user)
  const res = await request('GET', '/admin')
  assert.equal(res.status, 403)
  const entry = await logFor(res)
  assert.equal(entry.event_type, 'access_denied')
  assert.equal(entry.level, 'WARN')
  assert.equal(entry.user, USERS.user.username)
  assert.equal(entry.role, 'user')
})

test('POST /admin/fetch is forbidden to a regular user', async () => {
  const request = await loginAs(USERS.user)
  const res = await request('POST', '/admin/fetch', { form: { url: `${baseUrl}/health` } })
  assert.equal(res.status, 403)
  const entry = await logFor(res)
  assert.equal(entry.event_type, 'access_denied')
})

test('GET /admin redirects anonymous users to login', async () => {
  const res = await client()('GET', '/admin')
  assert.equal(res.status, 302)
  assert.equal(res.headers.get('location'), '/login')
})

test('GET /admin renders the user list for an administrator', async () => {
  const res = await admin('GET', '/admin')
  assert.equal(res.status, 200)
  assert.match(res.text, /jdupont@supportdesk\.local/)
  const entry = await logFor(res)
  assert.equal(entry.event_type, 'admin_view')
  assert.equal(entry.role, 'admin')
})

test('POST /admin/fetch returns the remote body and logs the requested URL', async () => {
  const res = await admin('POST', '/admin/fetch', { form: { url: `${baseUrl}/health` } })
  assert.equal(res.status, 200)
  assert.match(res.text, /status/)
  const entry = await logFor(res)
  assert.equal(entry.event_type, 'admin_fetch')
  assert.equal(JSON.parse(entry.body).url, `${baseUrl}/health`)
  assert.equal(entry.message, 'Admin fetch returned 200')
})

test('POST /admin/fetch with an invalid URL renders the error and logs it', async () => {
  const res = await admin('POST', '/admin/fetch', { form: { url: 'not-a-url' } })
  assert.equal(res.status, 200)
  assert.match(res.text, /Erreur/)
  const entry = await logFor(res)
  assert.equal(entry.event_type, 'admin_fetch')
  assert.match(entry.message, /^Admin fetch failed: /)
})
