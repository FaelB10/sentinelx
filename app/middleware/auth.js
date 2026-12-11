function isAuthenticated (req, res, next) {
  if (req.session && req.session.userId) return next()
  res.locals.logEvent = { event_type: 'unauthenticated_access', message: `Unauthenticated access to ${req.originalUrl.split('?')[0]}` }
  res.redirect('/login')
}

function isAdmin (req, res, next) {
  if (req.session && req.session.role === 'admin') return next()
  res.locals.logEvent = { event_type: 'access_denied', message: `Non-admin user denied access to ${req.originalUrl.split('?')[0]}` }
  res.status(403).send('Accès refusé')
}

module.exports = { isAuthenticated, isAdmin }
