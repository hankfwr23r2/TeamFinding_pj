import express from 'express';
import bcrypt from 'bcryptjs';
import { pool } from '../db/index.js';
import { requireAuth, signAuthToken } from '../middleware/auth.js';

const router = express.Router();

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PUBLIC_USER_FIELDS = `
  id, name, email, major, academic_year, bio,
  skills, goals, hours_per_week, availability_slots, created_at
`;

function sanitizeUser(row) {
  const { password_hash: _ignored, ...publicUser } = row;
  return publicUser;
}

function normalizeEmail(email) {
  return email.trim().toLowerCase();
}

router.post('/register', async (req, res) => {
  const { name, email, password } = req.body ?? {};

  if (typeof name !== 'string' || name.trim().length === 0) {
    return res.status(400).json({ message: 'Name is required' });
  }
  if (typeof email !== 'string' || !EMAIL_REGEX.test(email.trim())) {
    return res.status(400).json({ message: 'Valid email is required' });
  }
  if (typeof password !== 'string' || password.length < 6) {
    return res.status(400).json({ message: 'Password must be at least 6 characters' });
  }

  const normalizedEmail = normalizeEmail(email);
  const trimmedName = name.trim();

  try {
    const existing = await pool.query('SELECT id FROM users WHERE email = $1', [normalizedEmail]);
    if (existing.rows.length > 0) {
      return res.status(409).json({ message: 'Email already registered' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const { rows } = await pool.query(
      `INSERT INTO users (name, email, password_hash)
       VALUES ($1, $2, $3)
       RETURNING ${PUBLIC_USER_FIELDS}`,
      [trimmedName, normalizedEmail, passwordHash]
    );

    const user = rows[0];
    const token = signAuthToken(user);
    return res.status(201).json({ token, user });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ message: 'Email already registered' });
    }
    console.error('Register error:', err);
    return res.status(500).json({ message: 'Internal server error' });
  }
});

router.post('/login', async (req, res) => {
  const { email, password } = req.body ?? {};

  if (typeof email !== 'string' || email.trim().length === 0 || typeof password !== 'string' || password.length === 0) {
    return res.status(400).json({ message: 'Email and password are required' });
  }

  const normalizedEmail = normalizeEmail(email);

  try {
    const { rows } = await pool.query(
      `SELECT ${PUBLIC_USER_FIELDS}, password_hash
       FROM users
       WHERE email = $1`,
      [normalizedEmail]
    );

    if (rows.length === 0) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    const record = rows[0];
    const isMatch = await bcrypt.compare(password, record.password_hash);
    if (!isMatch) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    const user = sanitizeUser(record);
    const token = signAuthToken(user);
    return res.status(200).json({ token, user });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({ message: 'Internal server error' });
  }
});

router.get('/me', requireAuth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT ${PUBLIC_USER_FIELDS}
       FROM users
       WHERE id = $1`,
      [req.user.id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: 'User not found' });
    }

    return res.status(200).json({ user: rows[0] });
  } catch (err) {
    console.error('Auth me error:', err);
    return res.status(500).json({ message: 'Internal server error' });
  }
});

export default router;
