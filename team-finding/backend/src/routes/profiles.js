import express from 'express';
import { pool } from '../db/index.js';
import { requireAuth } from '../middleware/auth.js';
import { normalizeStringArray, VALID_SLOT_SET } from '../constants/profile.js';

const router = express.Router();

const SELF_USER_FIELDS = `
  id, name, email, major, academic_year, bio,
  skills, goals, hours_per_week, availability_slots, created_at
`;

const PUBLIC_PROFILE_FIELDS = `
  id, name, major, academic_year, bio,
  skills, goals, hours_per_week, availability_slots, created_at
`;

function validateOptionalString(value, fieldName) {
  if (value === undefined) {
    return { value: null };
  }
  if (typeof value !== 'string') {
    return { error: `${fieldName} must be a string` };
  }
  return { value: value.trim() };
}

function validateStringArray(value, fieldName) {
  if (value === undefined) {
    return { value: null };
  }
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    return { error: `${fieldName} must be an array of strings` };
  }
  return { value: normalizeStringArray(value) };
}

function parseProfileUpdateBody(body) {
  const {
    name,
    major,
    academic_year: academicYear,
    bio,
    skills,
    goals,
    hours_per_week: hoursPerWeek,
    availability_slots: availabilitySlots,
  } = body ?? {};

  let nextName = null;
  if (name !== undefined) {
    if (typeof name !== 'string' || name.trim().length === 0) {
      return { error: 'name must be a non-empty string' };
    }
    nextName = name.trim();
  }

  const majorResult = validateOptionalString(major, 'major');
  if (majorResult.error) return majorResult;

  const yearResult = validateOptionalString(academicYear, 'academic_year');
  if (yearResult.error) return yearResult;

  const bioResult = validateOptionalString(bio, 'bio');
  if (bioResult.error) return bioResult;

  const skillsResult = validateStringArray(skills, 'skills');
  if (skillsResult.error) return skillsResult;

  const goalsResult = validateStringArray(goals, 'goals');
  if (goalsResult.error) return goalsResult;

  let nextHours = null;
  if (hoursPerWeek !== undefined) {
    if (!Number.isInteger(hoursPerWeek) || hoursPerWeek < 0 || hoursPerWeek > 168) {
      return { error: 'hours_per_week must be an integer between 0 and 168' };
    }
    nextHours = hoursPerWeek;
  }

  let nextSlots = null;
  if (availabilitySlots !== undefined) {
    if (
      !Array.isArray(availabilitySlots) ||
      availabilitySlots.some((slot) => typeof slot !== 'string' || !VALID_SLOT_SET.has(slot))
    ) {
      return { error: 'availability_slots contains invalid slot keys' };
    }
    nextSlots = [...new Set(availabilitySlots)];
  }

  return {
    data: {
      name: nextName,
      major: majorResult.value,
      academicYear: yearResult.value,
      bio: bioResult.value,
      skills: skillsResult.value,
      goals: goalsResult.value,
      hoursPerWeek: nextHours,
      availabilitySlots: nextSlots,
    },
  };
}

/**
 * Returns the authenticated user's full profile.
 */
router.get('/me', requireAuth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT ${SELF_USER_FIELDS}
       FROM users
       WHERE id = $1`,
      [req.user.id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: 'User not found' });
    }

    return res.status(200).json({ user: rows[0] });
  } catch (err) {
    console.error('Get my profile error:', err);
    return res.status(500).json({ message: 'Internal server error' });
  }
});

/**
 * Updates the authenticated user's profile in PostgreSQL.
 */
router.put('/me', requireAuth, async (req, res) => {
  const parsed = parseProfileUpdateBody(req.body);
  if (parsed.error) {
    return res.status(400).json({ message: parsed.error });
  }

  const {
    name,
    major,
    academicYear,
    bio,
    skills,
    goals,
    hoursPerWeek,
    availabilitySlots,
  } = parsed.data;

  try {
    const { rows } = await pool.query(
      `UPDATE users
       SET name = COALESCE($1, name),
           major = COALESCE($2, major),
           academic_year = COALESCE($3, academic_year),
           bio = COALESCE($4, bio),
           skills = COALESCE($5::text[], skills),
           goals = COALESCE($6::text[], goals),
           hours_per_week = COALESCE($7, hours_per_week),
           availability_slots = COALESCE($8::text[], availability_slots)
       WHERE id = $9
       RETURNING ${SELF_USER_FIELDS}`,
      [
        name,
        major,
        academicYear,
        bio,
        skills,
        goals,
        hoursPerWeek,
        availabilitySlots,
        req.user.id,
      ]
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: 'User not found' });
    }

    return res.status(200).json({ user: rows[0] });
  } catch (err) {
    console.error('Update profile error:', err);
    return res.status(500).json({ message: 'Internal server error' });
  }
});

/**
 * Returns a student's public profile without email or password_hash.
 */
router.get('/:id', async (req, res) => {
  const rawId = req.params.id;
  if (!/^[1-9]\d*$/.test(rawId)) {
    return res.status(400).json({ message: 'Invalid profile id' });
  }

  const profileId = Number(rawId);
  if (!Number.isSafeInteger(profileId)) {
    return res.status(400).json({ message: 'Invalid profile id' });
  }

  try {
    const { rows } = await pool.query(
      `SELECT ${PUBLIC_PROFILE_FIELDS}
       FROM users
       WHERE id = $1`,
      [profileId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: 'Profile not found' });
    }

    return res.status(200).json({ user: rows[0] });
  } catch (err) {
    console.error('Get public profile error:', err);
    return res.status(500).json({ message: 'Internal server error' });
  }
});

export default router;
