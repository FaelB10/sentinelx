const Module = require('module')
const path = require('path')

const middleware = path.resolve(__dirname, '..', '..', '..', 'app', 'middleware')
const stubs = {
  [path.join(middleware, 'logger.js')]: (req, res, next) => next(),
  [path.join(middleware, 'metrics.js')]: {
    handler: (req, res) => res.status(404).end(),
    record () {},
    httpRequestsInFlight: { inc () {}, dec () {} },
    register: null
  }
}

const originalLoad = Module._load
Module._load = function load (request, parent, isMain) {
  try {
    const filename = Module._resolveFilename(request, parent, isMain)
    if (filename in stubs) return stubs[filename]
  } catch (_) {}
  return originalLoad.apply(this, arguments)
}
