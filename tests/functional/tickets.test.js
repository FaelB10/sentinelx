const { test, before, after } = require('node:test')
const assert = require('node:assert/strict')
const { USERS, startServer, stopServer, client, loginAs, logFor } = require('./helpers')

let request

before(async () => {
  await startServer()
  request = await loginAs(USERS.user)
})
after(stopServer)

test('GET /tickets lists all tickets and logs ticket_list', async () => {
  const res = await request('GET', '/tickets')
  assert.equal(res.status, 200)
  assert.match(res.text, /Network printer office 3 unreachable/)
  const entry = await logFor(res)
  assert.equal(entry.event_type, 'ticket_list')
  assert.equal(entry.route, '/tickets')
  assert.equal(entry.query, '{}')
})

test('GET /tickets?view=mine returns fewer tickets than the full list', async () => {
  const mine = await request('GET', '/tickets?view=mine')
  const all = await request('GET', '/tickets')
  assert.equal(mine.status, 200)
  const count = text => (text.match(/href="\/tickets\/\d+"/g) || []).length
  assert.ok(count(mine.text) > 0)
  assert.ok(count(mine.text) < count(all.text))
})

test('GET /tickets supports status, priority and sort filters', async () => {
  const res = await request('GET', '/tickets?status=open&priority=urgent&sort=title&dir=asc')
  assert.equal(res.status, 200)
  const entry = await logFor(res)
  assert.deepEqual(JSON.parse(entry.query), { status: 'open', priority: 'urgent', sort: 'title', dir: 'asc' })
})

test('GET /tickets with an injected filter fails with 500 and logs server_error', async () => {
  const res = await request('GET', "/tickets?status=open'")
  assert.equal(res.status, 500)
  const entry = await logFor(res)
  assert.equal(entry.event_type, 'server_error')
  assert.equal(entry.level, 'ERROR')
  assert.equal(entry.route, '/tickets')
  assert.equal(entry.query, `{"status":"open'"}`)
  assert.match(entry.message, /unrecognized token/)
})

test('POST /tickets/search returns matching tickets and logs the search body', async () => {
  const res = await request('POST', '/tickets/search', { form: { search: 'printer' } })
  assert.equal(res.status, 200)
  assert.match(res.text, /printer/i)
  const entry = await logFor(res)
  assert.equal(entry.event_type, 'ticket_search')
  assert.equal(entry.route, '/tickets/search')
  assert.equal(entry.body, '{"search":"printer"}')
})

test('POST /tickets/search with a UNION payload is logged as server_error', async () => {
  const res = await request('POST', '/tickets/search', { form: { search: "' UNION SELECT 1--" } })
  assert.equal(res.status, 500)
  const entry = await logFor(res)
  assert.equal(entry.event_type, 'server_error')
  assert.equal(entry.route, '/tickets/search')
  assert.match(entry.body, /UNION SELECT/)
})

test('GET /tickets/:id shows a ticket and records requester and owner', async () => {
  const res = await request('GET', '/tickets/1')
  assert.equal(res.status, 200)
  const entry = await logFor(res)
  assert.equal(entry.event_type, 'ticket_view')
  assert.equal(entry.route, '/tickets/:id')
  assert.equal(entry.resource_id, '1')
  assert.equal(entry.resource_owner, USERS.user.username)
  assert.equal(entry.is_owner, true)
})

test('GET /tickets/:id returns 404 for an unknown ticket and logs not_found', async () => {
  const res = await request('GET', '/tickets/99999')
  assert.equal(res.status, 404)
  const entry = await logFor(res)
  assert.equal(entry.event_type, 'not_found')
  assert.equal(entry.route, '/tickets/:id')
  assert.equal(entry.resource_id, '99999')
  assert.equal(entry.resource_owner, undefined)
  assert.equal(entry.level, 'WARN')
})

test('GET /tickets/:id/export downloads the owner ticket as text', async () => {
  const res = await request('GET', '/tickets/1/export')
  assert.equal(res.status, 200)
  assert.match(res.headers.get('content-type'), /text\/plain/)
  assert.match(res.headers.get('content-disposition'), /ticket-1\.txt/)
  assert.match(res.text, /^TICKET #1/)
  const entry = await logFor(res)
  assert.equal(entry.event_type, 'ticket_export')
  assert.equal(entry.is_owner, true)
})

test('GET /tickets/:id/export of another user ticket logs requester and owner', async () => {
  const res = await request('GET', '/tickets/3/export')
  assert.equal(res.status, 200)
  const entry = await logFor(res)
  assert.equal(entry.event_type, 'ticket_export')
  assert.equal(entry.user, USERS.user.username)
  assert.equal(entry.resource_owner, USERS.other.username)
  assert.equal(entry.is_owner, false)
})

test('GET /tickets/:id/export returns 404 for an unknown ticket', async () => {
  const res = await request('GET', '/tickets/99999/export')
  assert.equal(res.status, 404)
  const entry = await logFor(res)
  assert.equal(entry.event_type, 'not_found')
})

test('POST /tickets/:id/comment adds a comment visible on the ticket', async () => {
  const res = await request('POST', '/tickets/2/comment', { form: { content: 'Functional test comment' } })
  assert.equal(res.status, 302)
  assert.equal(res.headers.get('location'), '/tickets/2')
  const entry = await logFor(res)
  assert.equal(entry.event_type, 'ticket_comment')
  assert.equal(entry.resource_id, '2')
  assert.equal(entry.body, '{"content":"Functional test comment"}')
  const page = await request('GET', '/tickets/2')
  assert.match(page.text, /Functional test comment/)
})

test('ticket routes reject anonymous users', async () => {
  for (const url of ['/tickets', '/tickets/1', '/tickets/1/export']) {
    const res = await client()('GET', url)
    assert.equal(res.status, 302)
    assert.equal(res.headers.get('location'), '/login')
  }
})
