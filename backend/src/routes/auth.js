const express = require('express');
const { queryGet, queryRun } = require('../db');
const { verifyPassword, hashPassword } = require('../utils/password');
const { authenticate, signToken } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');

const router = express.Router();

// POST /api/auth/login — works with username or agent_code
router.post('/login', asyncHandler(async (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) {
    return res.status(400).json({ error: 'Username/Agent ID and password are required' });
  }

  const identifier = String(username).trim();
  const user = await queryGet(
    'SELECT * FROM users WHERE LOWER(username) = LOWER(?) OR LOWER(agent_code) = LOWER(?) LIMIT 1',
    [identifier, identifier]
  );

  if (!user || !verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ error: 'Invalid Agent ID/username or password' });
  }

  if (!user.is_active) {
    return res.status(403).json({ error: 'Your account is deactivated. Contact Admin.' });
  }

  const token = signToken(user);
  const { password_hash, ...safeUser } = user;
  res.json({ token, user: safeUser });
}));

// GET /api/auth/me
router.get('/me', authenticate, (req, res) => {
  res.json({ user: req.user });
});

// POST /api/auth/change-password
router.post('/change-password', authenticate, asyncHandler(async (req, res) => {
  const { current_password, new_password } = req.body || {};
  if (!current_password || !new_password || String(new_password).length < 6) {
    return res.status(400).json({ error: 'Current password and new password (min 6 chars) are required' });
  }

  const user = await queryGet('SELECT * FROM users WHERE id = ?', [req.user.id]);
  if (!user || !verifyPassword(current_password, user.password_hash)) {
    return res.status(400).json({ error: 'Current password is incorrect' });
  }

  await queryRun(
    'UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
    [hashPassword(new_password), req.user.id]
  );
  res.json({ message: 'Password updated successfully' });
}));

module.exports = router;
