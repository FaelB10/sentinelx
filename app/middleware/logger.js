const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const metrics = require('./metrics')

const SERVICE = 'supportdesk'
const MAX_FIELD_LENGTH = Number(process.env.LOG_MAX_FIELD_LENGTH) || 2048
const SENSITIVE_KEYS = /pass|pwd|secret|token/i
const RESULT_EVENTS = new Set(['auth_success', 'auth_failure', 'unauthenticated_access', 'access_denied', 'not_found', 'server_error'])
const WARN_EVENTS = new Set(['auth_failure', 'unauthenticated_access', 'access_denied', 'not_found'])

const logFile = process.env.LOG_FILE || path.join(__dirname, '..', 'logs', 'app.json')
fs.mkdirSync(path.dirname(logFile), { recursive: true })
const stream = fs.createWriteStream(logFile, { flags: 'a' })

function truncate (value) {
  const str = value === undefined || value === null ? '' : String(value)
  return str.length > MAX_FIELD_LENGTH ? str.slice(0, MAX_FIELD_LENGTH) : str
}

function redact (value) {
  if (Array.isArray(value)) return value.map(redact)
  if (!value || typeof value !== 'object') return value
  const result = {}
  for (const [key, item] of Object.entries(value)) {
    result[key] = SENSITIVE_KEYS.test(key) ? '[REDACTED]' : redact(item)
  }
  return result
}

function serialize (value) {
  if (!value || typeof value !== 'object') return '{}'
  return truncate(JSON.stringify(redact(value)))
}

function normalizeIp (ip) {
  if (!ip) return ''
  return ip.startsWith('::ffff:') ? ip.slice(7) : ip
}

function captureRoute (req) {
  let current
  let label = 'unmatched'
  Object.defineProperty(req, 'route', {
    configurable: true,
    enumerable: true,
    get () { return current },
    set (route) {
      current = route
      if (!route) return
      const base = req.baseUrl || ''
      label = route.path === '/' && base ? base : base + route.path
    }
  })
  return () => label
}

function identity (session) {
  if (!session || !session.userId) return null
  return { user: session.username, role: session.role }
}

function resolveEventType (status, context) {
  if (status >= 500) return 'server_error'
  if (RESULT_EVENTS.has(context.event_type)) return context.event_type
  if (status === 404) return 'not_found'
  if (status === 403) return 'access_denied'
  return context.event_type || 'http_request'
}

function resolveLevel (eventType, status) {
  if (status >= 500) return 'ERROR'
  if (WARN_EVENTS.has(eventType) || status >= 400) return 'WARN'
  return 'INFO'
}

function logger (req, res, next) {
  const start = process.hrtime.bigint()
  const requestId = crypto.randomUUID()
  const initialIdentity = identity(req.session)
  const routeLabel = captureRoute(req)
  let done = false

  res.locals.logEvent = {}
  res.setHeader('X-Request-Id', requestId)
  metrics.httpRequestsInFlight.inc()

  function emit () {
    if (done) return
    done = true
    metrics.httpRequestsInFlight.dec()

    const seconds = Number(process.hrtime.bigint() - start) / 1e9
    const context = res.locals.logEvent || {}
    const status = res.statusCode
    const eventType = resolveEventType(status, context)
    const who = identity(req.session) || initialIdentity || { user: 'anonymous', role: 'anonymous' }
    const endpoint = req.originalUrl.split('?')[0]
    const { event_type: routeEvent, message, ...extra } = context

    let text = message || `${req.method} ${endpoint} ${status}`
    if (eventType === 'server_error') text = res.locals.error || 'Internal server error'
    else if (eventType === 'not_found') text = `Not found: ${req.method} ${endpoint}`

    const entry = {
      timestamp: new Date().toISOString(),
      level: resolveLevel(eventType, status),
      event_type: eventType,
      service: SERVICE,
      request_id: requestId,
      source_ip: normalizeIp(req.ip),
      user: who.user,
      role: who.role,
      method: req.method,
      endpoint,
      route: eventType === 'not_found' && !routeEvent ? 'unmatched' : routeLabel(),
      url: truncate(req.originalUrl),
      status_code: status,
      duration_ms: Math.round(seconds * 1000),
      message: truncate(text),
      query: serialize(req.query),
      body: serialize(req.body),
      user_agent: req.get('user-agent') || '',
      remote_addr: normalizeIp(req.socket.remoteAddress),
      x_forwarded_for: req.get('x-forwarded-for') || '',
      ...extra
    }

    stream.write(JSON.stringify(entry) + '\n')
    metrics.record(entry, seconds)
  }

  res.on('finish', emit)
  res.on('close', emit)
  next()
}

function close (callback) {
  stream.end(callback)
}

module.exports = logger
module.exports.close = close
