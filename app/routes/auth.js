const express = require('express')
const db = require('../database/db')

const router = express.Router()

router.get('/login', (req, res) => {
  if (req.session && req.session.userId) return res.redirect('/dashboard')
  res.render('login', { error: req.query.error === '1' })
})

router.post('/login', (req, res) => {
  const { email, password } = req.body
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email)
  if (!user || user.password !== password) {
    res.locals.logEvent = {
      event_type: 'auth_failure',
      login_identifier: String(email || ''),
      message: `Login failed: ${user ? 'invalid_password' : 'unknown_user'}`
    }
    return res.redirect('/login?error=1')
  }
  req.session.userId = user.id
  req.session.role = user.role
  req.session.username = user.username
  req.session.display_name = user.display_name || null
  req.session.theme = user.theme || 'light'
  res.locals.logEvent = {
    event_type: 'auth_success',
    login_identifier: String(email),
    message: 'Login succeeded'
  }
  res.redirect('/dashboard')
})

router.get('/logout', (req, res) => {
  res.locals.logEvent = { event_type: 'logout', message: 'User logged out' }
  req.session.destroy(() => res.redirect('/login'))
})

module.exports = router
