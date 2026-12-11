const fs = require('fs')
const path = require('path')

const TRAFFIC_VERSION = '1.0.0'
const USER_AGENT = 'SentinelX-Traffic/1.0'

const ACCOUNTS = [
  { email: 'jdupont@supportdesk.local', password: 'User_123', role: 'user' },
  { email: 'mmartin@supportdesk.local', password: 'User_123', role: 'user' },
  { email: 'tchamberlain@supportdesk.local', password: 'User_123', role: 'user' },
  { email: 'kwhite@supportdesk.local', password: 'User_123', role: 'user' },
  { email: 'rlee@supportdesk.local', password: 'User_123', role: 'user' },
  { email: 'aperez@supportdesk.local', password: 'User_123', role: 'user' },
  { email: 'sbrown@supportdesk.local', password: 'User_123', role: 'user' },
  { email: 'nlindqvist@supportdesk.local', password: 'User_123', role: 'user' },
  { email: 'helpdesk@supportdesk.local', password: 'Help_123', role: 'admin' },
  { email: 'admin@supportdesk.local', password: 'Admin_123', role: 'admin' }
]

const STATUSES = ['open', 'in_progress', 'resolved', 'closed']
const PRIORITIES = ['low', 'medium', 'high', 'urgent']
const SORTS = ['title', 'priority', 'status', 'created_at']
const SEARCH_TERMS = ['printer', 'vpn', 'outlook', 'wifi', 'badge', 'backup', 'password', 'teams', 'monitor', 'laptop', 'scanner', 'license']
const KB_DOCS = ['vpn-guide.html', 'password-policy.html', 'badge-access-procedure.html']
const COMMENTS = [
  'Any update on this one please',
  'Still happening this morning on my workstation',
  'Thanks, it works again after the reboot',
  'I can provide more details during the afternoon',
  'Same issue for two colleagues in my team'
]
const DISPLAY_NAMES = ['Team member', 'Support user', 'Office staff']

const ACTIONS = [
  { name: 'dashboard', weight: 18 },
  { name: 'ticket_list', weight: 22 },
  { name: 'ticket_view', weight: 20 },
  { name: 'ticket_search', weight: 10 },
  { name: 'ticket_export_own', weight: 5 },
  { name: 'ticket_comment_own', weight: 3 },
  { name: 'profile_view', weight: 5 },
  { name: 'profile_update', weight: 2 },
  { name: 'kb_list', weight: 5 },
  { name: 'kb_view', weight: 7 },
  { name: 'admin_view', weight: 3, adminOnly: true }
]

const DEFAULTS = {
  target: 'http://localhost:3000',
  users: 10,
  rate: 5,
  duration: 1800,
  seed: 42,
  report: '',
  quiet: false
}

function parseArgs (argv) {
  const options = { ...DEFAULTS }
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i].replace(/^--/, '')
    if (key === 'quiet') { options.quiet = true; continue }
    if (!(key in DEFAULTS)) throw new Error(`Unknown option --${key}`)
    const value = argv[++i]
    options[key] = typeof DEFAULTS[key] === 'number' ? Number(value) : value
  }
  return options
}

function prng (seed) {
  let state = seed >>> 0
  return function next () {
    state = (state + 0x6D2B79F5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function pick (random, list) {
  return list[Math.floor(random() * list.length)]
}

function pickWeighted (random, list) {
  const total = list.reduce((sum, item) => sum + item.weight, 0)
  let roll = random() * total
  for (const item of list) {
    roll -= item.weight
    if (roll < 0) return item
  }
  return list[list.length - 1]
}

function createLimiter (rate) {
  const interval = 1000 / rate
  let next = Date.now()
  return function acquire () {
    const now = Date.now()
    next = Math.max(next, now)
    const wait = next - now
    next += interval
    return new Promise(resolve => setTimeout(resolve, wait))
  }
}

function ticketIds (html) {
  return [...new Set([...html.matchAll(/href="\/tickets\/(\d+)"/g)].map(m => Number(m[1])))]
}

class VirtualUser {
  constructor (index, account, options, stats, acquire, deadline) {
    this.account = account
    this.ip = `198.51.100.${21 + index}`
    this.random = prng(options.seed + index * 7919)
    this.target = options.target.replace(/\/$/, '')
    this.stats = stats
    this.acquire = acquire
    this.deadline = deadline
    this.cookie = ''
    this.loggedIn = false
    this.knownTickets = []
    this.ownTickets = []
    this.actionsLeft = 0
  }

  async request (method, url, form) {
    await this.acquire()
    const headers = { 'user-agent': USER_AGENT, 'x-forwarded-for': this.ip }
    if (this.cookie) headers.cookie = this.cookie
    const init = { method, headers, redirect: 'manual', signal: AbortSignal.timeout(10000) }
    if (form) {
      headers['content-type'] = 'application/x-www-form-urlencoded'
      init.body = new URLSearchParams(form).toString()
    }
    this.stats.requests++
    const res = await fetch(this.target + url, init)
    const setCookie = res.headers.getSetCookie()
    if (setCookie.length) this.cookie = setCookie.map(c => c.split(';')[0]).join('; ')
    const text = await res.text()
    this.stats.byStatus[res.status] = (this.stats.byStatus[res.status] || 0) + 1
    return { status: res.status, location: res.headers.get('location') || '', text }
  }

  expect (res, action, statuses) {
    if (statuses.includes(res.status)) return true
    if (res.status === 302 && res.location === '/login') {
      this.loggedIn = false
      this.cookie = ''
      this.stats.sessionLost++
      return false
    }
    this.stats.unexpected.push({ at: new Date().toISOString(), user: this.account.email, action, status: res.status })
    return false
  }

  async login () {
    const res = await this.request('POST', '/login', { email: this.account.email, password: this.account.password })
    if (res.location !== '/dashboard') {
      this.stats.unexpected.push({ at: new Date().toISOString(), user: this.account.email, action: 'login', status: res.status, location: res.location })
      return
    }
    this.stats.logins++
    this.loggedIn = true
    this.actionsLeft = 20 + Math.floor(this.random() * 40)
    const dashboard = await this.request('GET', '/dashboard')
    this.expect(dashboard, 'dashboard', [200])
    const mine = await this.request('GET', '/tickets?view=mine')
    if (this.expect(mine, 'ticket_list', [200])) this.ownTickets = ticketIds(mine.text)
  }

  async logout () {
    const res = await this.request('GET', '/logout')
    this.expect(res, 'logout', [302])
    this.stats.logouts++
    this.loggedIn = false
    this.cookie = ''
  }

  async run (name) {
    const random = this.random
    switch (name) {
      case 'dashboard':
        return this.expect(await this.request('GET', '/dashboard'), name, [200])
      case 'ticket_list': {
        const params = new URLSearchParams()
        if (random() < 0.3) params.set('view', 'mine')
        if (random() < 0.4) params.set('status', pick(random, STATUSES))
        if (random() < 0.3) params.set('priority', pick(random, PRIORITIES))
        if (random() < 0.4) { params.set('sort', pick(random, SORTS)); params.set('dir', random() < 0.5 ? 'asc' : 'desc') }
        const query = params.toString()
        const res = await this.request('GET', '/tickets' + (query ? '?' + query : ''))
        if (this.expect(res, name, [200])) {
          const ids = ticketIds(res.text)
          if (ids.length) this.knownTickets = [...new Set([...this.knownTickets, ...ids])]
        }
        return
      }
      case 'ticket_view': {
        if (!this.knownTickets.length) return this.run('ticket_list')
        return this.expect(await this.request('GET', `/tickets/${pick(random, this.knownTickets)}`), name, [200])
      }
      case 'ticket_search':
        return this.expect(await this.request('POST', '/tickets/search', { search: pick(random, SEARCH_TERMS) }), name, [200])
      case 'ticket_export_own': {
        if (!this.ownTickets.length) return this.run('dashboard')
        return this.expect(await this.request('GET', `/tickets/${pick(random, this.ownTickets)}/export`), name, [200])
      }
      case 'ticket_comment_own': {
        if (!this.ownTickets.length) return this.run('dashboard')
        const id = pick(random, this.ownTickets)
        if (this.expect(await this.request('POST', `/tickets/${id}/comment`, { content: pick(random, COMMENTS) }), name, [302])) {
          return this.expect(await this.request('GET', `/tickets/${id}`), 'ticket_view', [200])
        }
        return
      }
      case 'profile_view':
        return this.expect(await this.request('GET', '/profile'), name, [200])
      case 'profile_update':
        if (this.expect(await this.request('POST', '/profile', { display_name: pick(random, DISPLAY_NAMES), theme: random() < 0.5 ? 'light' : 'dark' }), name, [302])) {
          return this.expect(await this.request('GET', '/profile'), 'profile_view', [200])
        }
        return
      case 'kb_list':
        return this.expect(await this.request('GET', '/kb/'), name, [200])
      case 'kb_view':
        return this.expect(await this.request('GET', `/kb/view?doc=${pick(random, KB_DOCS)}`), name, [200])
      case 'admin_view':
        return this.expect(await this.request('GET', '/admin'), name, [200])
    }
  }

  async loop () {
    const actions = ACTIONS.filter(a => !a.adminOnly || this.account.role === 'admin')
    let backoff = 1000
    while (Date.now() < this.deadline) {
      try {
        if (!this.loggedIn) await this.login()
        if (!this.loggedIn) continue
        if (this.actionsLeft-- <= 0) { await this.logout(); continue }
        const action = pickWeighted(this.random, actions)
        this.stats.byAction[action.name] = (this.stats.byAction[action.name] || 0) + 1
        await this.run(action.name)
        backoff = 1000
      } catch (err) {
        this.stats.networkErrors++
        this.loggedIn = false
        this.cookie = ''
        if (!this.stats.outages.length || this.stats.outages[this.stats.outages.length - 1].recovered) {
          this.stats.outages.push({ start: new Date().toISOString(), recovered: null })
        }
        await new Promise(resolve => setTimeout(resolve, backoff))
        backoff = Math.min(backoff * 2, 5000)
        continue
      }
      const outage = this.stats.outages[this.stats.outages.length - 1]
      if (outage && !outage.recovered) outage.recovered = new Date().toISOString()
    }
  }
}

async function runTraffic (input = {}) {
  const options = { ...DEFAULTS, ...input }
  const accounts = ACCOUNTS.slice(0, Math.min(options.users, ACCOUNTS.length))
  const stats = {
    requests: 0, logins: 0, logouts: 0, sessionLost: 0, networkErrors: 0,
    byAction: {}, byStatus: {}, unexpected: [], outages: []
  }
  const startedAt = Date.now()
  const deadline = startedAt + options.duration * 1000
  const acquire = createLimiter(options.rate)
  const users = accounts.map((account, i) => new VirtualUser(i, account, options, stats, acquire, deadline))

  let ticker
  if (!options.quiet) {
    ticker = setInterval(() => {
      const elapsed = (Date.now() - startedAt) / 1000
      console.log(`[traffic] ${Math.round(elapsed)}s requests=${stats.requests} rate=${(stats.requests / elapsed).toFixed(2)}/s unexpected=${stats.unexpected.length} network_errors=${stats.networkErrors}`)
    }, 60000)
  }

  await Promise.all(users.map(user => user.loop()))
  if (ticker) clearInterval(ticker)

  const endedAt = Date.now()
  const report = {
    version: TRAFFIC_VERSION,
    user_agent: USER_AGENT,
    params: { target: options.target, users: accounts.length, rate: options.rate, duration: options.duration, seed: options.seed },
    source_ips: users.map(user => user.ip),
    started_at: new Date(startedAt).toISOString(),
    ended_at: new Date(endedAt).toISOString(),
    achieved_rate: Number((stats.requests / ((endedAt - startedAt) / 1000)).toFixed(3)),
    ...stats
  }
  if (options.report) {
    fs.mkdirSync(path.dirname(path.resolve(options.report)), { recursive: true })
    fs.writeFileSync(options.report, JSON.stringify(report, null, 2) + '\n')
  }
  return report
}

if (require.main === module) {
  const options = parseArgs(process.argv.slice(2))
  console.log(`[traffic] SentinelX traffic ${TRAFFIC_VERSION} target=${options.target} users=${options.users} rate=${options.rate}/s duration=${options.duration}s seed=${options.seed}`)
  runTraffic(options).then(report => {
    console.log(`[traffic] done requests=${report.requests} achieved_rate=${report.achieved_rate}/s unexpected=${report.unexpected.length} network_errors=${report.networkErrors} session_lost=${report.sessionLost}`)
    process.exitCode = report.unexpected.length ? 1 : 0
  }).catch(err => {
    console.error(err)
    process.exitCode = 2
  })
}

module.exports = { runTraffic, ACCOUNTS, USER_AGENT, TRAFFIC_VERSION }
