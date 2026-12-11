const client = require('prom-client')

const register = new client.Registry()

client.collectDefaultMetrics({ register, prefix: 'supportdesk_' })

const httpRequestsTotal = new client.Counter({
  name: 'supportdesk_http_requests_total',
  help: 'Total number of HTTP requests handled, by method, route pattern and status code.',
  labelNames: ['method', 'route', 'status_code'],
  registers: [register]
})

const httpRequestDuration = new client.Histogram({
  name: 'supportdesk_http_request_duration_seconds',
  help: 'HTTP request processing time in seconds, by method and route pattern.',
  labelNames: ['method', 'route'],
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5],
  registers: [register]
})

const authAttemptsTotal = new client.Counter({
  name: 'supportdesk_auth_attempts_total',
  help: 'Total number of login attempts, by result.',
  labelNames: ['result'],
  registers: [register]
})

const logEventsTotal = new client.Counter({
  name: 'supportdesk_log_events_total',
  help: 'Total number of events written to the structured log, by event type and level.',
  labelNames: ['event_type', 'level'],
  registers: [register]
})

const httpRequestsInFlight = new client.Gauge({
  name: 'supportdesk_http_requests_in_flight',
  help: 'Number of HTTP requests currently being processed.',
  registers: [register]
})

function record (entry, seconds) {
  httpRequestsTotal.inc({ method: entry.method, route: entry.route, status_code: String(entry.status_code) })
  httpRequestDuration.observe({ method: entry.method, route: entry.route }, seconds)
  logEventsTotal.inc({ event_type: entry.event_type, level: entry.level })
  if (entry.event_type === 'auth_success') authAttemptsTotal.inc({ result: 'success' })
  if (entry.event_type === 'auth_failure') authAttemptsTotal.inc({ result: 'failure' })
}

async function handler (req, res, next) {
  try {
    res.set('Content-Type', register.contentType)
    res.end(await register.metrics())
  } catch (err) {
    next(err)
  }
}

module.exports = { register, record, handler, httpRequestsInFlight }
