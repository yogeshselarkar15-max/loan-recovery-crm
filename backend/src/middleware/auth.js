const jwt = require('jsonwebtoken');
const { queryGet } = require('../db');

const JWT_SECRET = process.env.JWT_SECRET || 'recovery-crm-local-dev-secret-2026';

function signToken(user) {
  return jwt.sign(
    { id: user.id, role: user.role, agent_code: user.agent_code, username: user.username },
    JWT_SECRET,
    { expiresIn: '30d' }
  );
}

async function authenticate(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null;
  if (!token) {
    return res.status(401).json({ error: 'Authentication token required' });
  }
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const user = await queryGet(
      'SELECT id, agent_code, username, full_name, phone, email, role, assigned_zone, is_active FROM users WHERE id = ?',
      [decoded.id]
    );
    if (!user || !user.is_active) {
      return res.status(401).json({ error: 'Account inactive or not found' });
    }
    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
}

module.exports = { authenticate, requireAdmin, signToken };
