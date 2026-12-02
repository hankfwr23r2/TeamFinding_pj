import express from 'express';
import { pool } from '../db/index.js';
import { requireAuth } from '../middleware/auth.js';
import { acceptApplicationTx } from '../services/applicationService.js';

const router = express.Router();

const MAX_INT32 = 2147483647;
const VALID_REVIEW_STATUSES = new Set(['accepted', 'rejected']);

function parsePositiveIntId(rawId) {
  if (typeof rawId === 'number') {
    return Number.isInteger(rawId) && rawId > 0 && rawId <= MAX_INT32 ? rawId : null;
  }
  if (typeof rawId !== 'string' || !/^[1-9]\d*$/.test(rawId)) {
    return null;
  }
  const parsed = Number(rawId);
  if (!Number.isSafeInteger(parsed) || parsed > MAX_INT32) {
    return null;
  }
  return parsed;
}

async function applyStatusDecision(appRow, nextStatus) {
  if (nextStatus === 'rejected') {
    const { rows: updated } = await pool.query(
      `UPDATE applications
       SET status = 'rejected'
       WHERE id = $1
       RETURNING *`,
      [appRow.id]
    );
    return updated[0];
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const updatedApp = await acceptApplicationTx(client, appRow);
    await client.query('COMMIT');
    return updatedApp;
  } catch (txErr) {
    await client.query('ROLLBACK');
    throw txErr;
  } finally {
    client.release();
  }
}

router.post('/projects/:id/roles/:roleId/apply', requireAuth, async (req, res) => {
  const projectId = parsePositiveIntId(req.params.id);
  const roleId = parsePositiveIntId(req.params.roleId);
  if (!projectId || !roleId) {
    return res.status(400).json({ message: 'Invalid project or role id' });
  }

  const rawMessage = req.body?.message;
  if (rawMessage !== undefined && typeof rawMessage !== 'string') {
    return res.status(400).json({ message: 'message must be a string' });
  }
  const message = typeof rawMessage === 'string' ? rawMessage.trim() : '';

  try {
    const { rows: projectRows } = await pool.query(
      'SELECT id, owner_id, status FROM projects WHERE id = $1',
      [projectId]
    );
    if (projectRows.length === 0) {
      return res.status(404).json({ message: 'Project not found' });
    }
    const project = projectRows[0];

    if (project.status !== 'open') {
      return res.status(400).json({ message: 'Project is not open for applications' });
    }
    if (project.owner_id === req.user.id) {
      return res.status(400).json({ message: 'Project owner cannot apply to own project' });
    }

    const { rows: roleRows } = await pool.query(
      'SELECT id, project_id, slots_needed, slots_filled FROM project_roles WHERE id = $1 AND project_id = $2',
      [roleId, projectId]
    );
    if (roleRows.length === 0) {
      return res.status(404).json({ message: 'Role not found in this project' });
    }
    const role = roleRows[0];

    if (role.slots_filled >= role.slots_needed) {
      return res.status(409).json({ message: 'Role is already full' });
    }

    const { rows: memberRows } = await pool.query(
      'SELECT id FROM project_members WHERE project_id = $1 AND user_id = $2',
      [projectId, req.user.id]
    );
    if (memberRows.length > 0) {
      return res.status(409).json({ message: 'You are already a member of this project' });
    }

    const { rows: pendingRows } = await pool.query(
      `SELECT id FROM applications
       WHERE role_id = $1 AND user_id = $2 AND status = 'pending'`,
      [roleId, req.user.id]
    );
    if (pendingRows.length > 0) {
      return res.status(409).json({ message: 'You already have a pending application for this role' });
    }

    const { rows: inserted } = await pool.query(
      `INSERT INTO applications (project_id, role_id, user_id, type, status, message)
       VALUES ($1, $2, $3, 'apply', 'pending', $4)
       RETURNING *`,
      [projectId, roleId, req.user.id, message]
    );

    return res.status(201).json({ application: inserted[0] });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ message: 'You already have a pending application for this role' });
    }
    console.error('POST /projects/:id/roles/:roleId/apply error:', err);
    return res.status(500).json({ message: 'Internal server error' });
  }
});

router.get('/projects/:id/applications', requireAuth, async (req, res) => {
  const projectId = parsePositiveIntId(req.params.id);
  if (!projectId) {
    return res.status(400).json({ message: 'Invalid project id' });
  }

  try {
    const { rows: projectRows } = await pool.query(
      'SELECT id, owner_id FROM projects WHERE id = $1',
      [projectId]
    );
    if (projectRows.length === 0) {
      return res.status(404).json({ message: 'Project not found' });
    }
    if (projectRows[0].owner_id !== req.user.id) {
      return res.status(403).json({ message: 'Forbidden: only project owner can view applications' });
    }

    const { rows } = await pool.query(
      `SELECT a.id, a.project_id, a.role_id, a.user_id, a.type, a.status,
              a.message, a.ai_reason, a.created_at,
              u.name AS applicant_name,
              u.email AS applicant_email,
              u.skills AS applicant_skills,
              u.goals AS applicant_goals,
              u.hours_per_week AS applicant_hours_per_week,
              pr.role_name
       FROM applications a
       JOIN users u ON u.id = a.user_id
       JOIN project_roles pr ON pr.id = a.role_id
       WHERE a.project_id = $1
       ORDER BY a.created_at DESC, a.id DESC`,
      [projectId]
    );

    return res.json({ applications: rows });
  } catch (err) {
    console.error('GET /projects/:id/applications error:', err);
    return res.status(500).json({ message: 'Internal server error' });
  }
});

router.patch('/applications/:appId/review', requireAuth, async (req, res) => {
  const appId = parsePositiveIntId(req.params.appId);
  if (!appId) {
    return res.status(400).json({ message: 'Invalid application id' });
  }

  const nextStatus = req.body?.status;
  if (!VALID_REVIEW_STATUSES.has(nextStatus)) {
    return res.status(400).json({ message: "status must be 'accepted' or 'rejected'" });
  }

  try {
    const { rows: appRows } = await pool.query(
      `SELECT a.*, p.owner_id
       FROM applications a
       JOIN projects p ON p.id = a.project_id
       WHERE a.id = $1`,
      [appId]
    );
    if (appRows.length === 0) {
      return res.status(404).json({ message: 'Application not found' });
    }

    const appRow = appRows[0];
    if (appRow.owner_id !== req.user.id) {
      return res.status(403).json({ message: 'Forbidden: only project owner can review applications' });
    }
    if (appRow.type !== 'apply' || appRow.status !== 'pending') {
      return res.status(400).json({ message: 'Only pending apply applications can be reviewed' });
    }

    const updatedApp = await applyStatusDecision(appRow, nextStatus);
    return res.json({ application: updatedApp });
  } catch (err) {
    if (err.status) {
      return res.status(err.status).json({ message: err.message });
    }
    console.error('PATCH /applications/:appId/review error:', err);
    return res.status(500).json({ message: 'Internal server error' });
  }
});

router.post('/projects/:id/roles/:roleId/invite', requireAuth, async (req, res) => {
  const projectId = parsePositiveIntId(req.params.id);
  const roleId = parsePositiveIntId(req.params.roleId);
  const targetUserId = parsePositiveIntId(req.body?.userId);
  if (!projectId || !roleId || !targetUserId) {
    return res.status(400).json({ message: 'Invalid projectId, roleId, or userId' });
  }

  const rawAiReason = req.body?.aiReason;
  if (rawAiReason !== undefined && typeof rawAiReason !== 'string') {
    return res.status(400).json({ message: 'aiReason must be a string' });
  }
  const rawMessage = req.body?.message;
  if (rawMessage !== undefined && typeof rawMessage !== 'string') {
    return res.status(400).json({ message: 'message must be a string' });
  }

  const aiReason = typeof rawAiReason === 'string' ? rawAiReason.trim() : '';
  const message = typeof rawMessage === 'string' ? rawMessage.trim() : '';

  try {
    const { rows: projectRows } = await pool.query(
      'SELECT id, owner_id, status FROM projects WHERE id = $1',
      [projectId]
    );
    if (projectRows.length === 0) {
      return res.status(404).json({ message: 'Project not found' });
    }

    const project = projectRows[0];
    if (project.status !== 'open') {
      return res.status(400).json({ message: 'Project is not open for invites' });
    }
    if (project.owner_id !== req.user.id) {
      return res.status(403).json({ message: 'Forbidden: only project owner can send invites' });
    }
    if (targetUserId === req.user.id) {
      return res.status(400).json({ message: 'Project owner cannot invite themselves' });
    }

    const { rows: roleRows } = await pool.query(
      'SELECT id, project_id, slots_needed, slots_filled FROM project_roles WHERE id = $1 AND project_id = $2',
      [roleId, projectId]
    );
    if (roleRows.length === 0) {
      return res.status(404).json({ message: 'Role not found in this project' });
    }
    const role = roleRows[0];

    const { rows: userRows } = await pool.query(
      'SELECT id FROM users WHERE id = $1',
      [targetUserId]
    );
    if (userRows.length === 0) {
      return res.status(404).json({ message: 'Target user not found' });
    }

    const { rows: memberRows } = await pool.query(
      'SELECT id FROM project_members WHERE project_id = $1 AND user_id = $2',
      [projectId, targetUserId]
    );
    if (memberRows.length > 0) {
      return res.status(409).json({ message: 'User is already a member of this project' });
    }

    if (role.slots_filled >= role.slots_needed) {
      return res.status(409).json({ message: 'Role is already full' });
    }

    const { rows: pendingRows } = await pool.query(
      `SELECT id FROM applications
       WHERE role_id = $1 AND user_id = $2 AND status = 'pending'`,
      [roleId, targetUserId]
    );
    if (pendingRows.length > 0) {
      return res.status(409).json({ message: 'User already has a pending application or invite for this role' });
    }

    const { rows: inserted } = await pool.query(
      `INSERT INTO applications (project_id, role_id, user_id, type, status, message, ai_reason)
       VALUES ($1, $2, $3, 'invite', 'pending', $4, $5)
       RETURNING *`,
      [projectId, roleId, targetUserId, message, aiReason]
    );

    return res.status(201).json({ application: inserted[0] });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ message: 'User already has a pending application or invite for this role' });
    }
    console.error('POST /projects/:id/roles/:roleId/invite error:', err);
    return res.status(500).json({ message: 'Internal server error' });
  }
});

router.get('/applications/me', requireAuth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT a.id, a.project_id, a.role_id, a.user_id, a.type, a.status,
              a.message, a.ai_reason, a.created_at,
              p.title AS project_title,
              p.goal AS project_goal,
              p.status AS project_status,
              owner.name AS owner_name,
              pr.role_name,
              pr.required_skills,
              pr.slots_needed,
              pr.slots_filled
       FROM applications a
       JOIN projects p ON p.id = a.project_id
       JOIN users owner ON owner.id = p.owner_id
       JOIN project_roles pr ON pr.id = a.role_id
       WHERE a.user_id = $1
       ORDER BY a.created_at DESC, a.id DESC`,
      [req.user.id]
    );

    return res.json({ applications: rows });
  } catch (err) {
    console.error('GET /applications/me error:', err);
    return res.status(500).json({ message: 'Internal server error' });
  }
});

router.patch('/applications/:appId/respond', requireAuth, async (req, res) => {
  const appId = parsePositiveIntId(req.params.appId);
  if (!appId) {
    return res.status(400).json({ message: 'Invalid application id' });
  }

  const nextStatus = req.body?.status;
  if (!VALID_REVIEW_STATUSES.has(nextStatus)) {
    return res.status(400).json({ message: "status must be 'accepted' or 'rejected'" });
  }

  try {
    const { rows: appRows } = await pool.query(
      'SELECT * FROM applications WHERE id = $1',
      [appId]
    );
    if (appRows.length === 0) {
      return res.status(404).json({ message: 'Application not found' });
    }

    const appRow = appRows[0];
    if (appRow.user_id !== req.user.id) {
      return res.status(403).json({ message: 'Forbidden: only the invited user can respond to this invite' });
    }
    if (appRow.type !== 'invite' || appRow.status !== 'pending') {
      return res.status(400).json({ message: 'Only pending invites can be responded to' });
    }

    const updatedApp = await applyStatusDecision(appRow, nextStatus);
    return res.json({ application: updatedApp });
  } catch (err) {
    if (err.status) {
      return res.status(err.status).json({ message: err.message });
    }
    console.error('PATCH /applications/:appId/respond error:', err);
    return res.status(500).json({ message: 'Internal server error' });
  }
});

export default router;
