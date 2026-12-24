const jwt = require('jsonwebtoken');

function readCookie(req, name) {
  const cookie = (req.headers.cookie || '').split(';').map(v => v.trim()).find(v => v.startsWith(`${name}=`));
  return cookie ? decodeURIComponent(cookie.slice(name.length + 1)) : null;
}

function auth(requiredType) {
  return (req, res, next) => {
    const cookieName = requiredType === 'admin' ? 'admin_session' : 'member_session';
    const token = readCookie(req, cookieName);
    if (!token) return res.status(401).json({ error: 'Authentication required' });
    try {
      const payload = jwt.verify(token, process.env.JWT_SECRET);
      if (requiredType && payload.type !== requiredType) {
        return res.status(403).json({ error: 'Access denied' });
      }
      req.user = payload;
      next();
    } catch {
      return res.status(401).json({ error: 'Session expired or invalid' });
    }
  };
}

function memberAuth(req, res, next) {
  return auth('member')(req, res, next);
}

function adminAuth(req, res, next) {
  return auth('admin')(req, res, next);
}

module.exports = { auth, memberAuth, adminAuth };
