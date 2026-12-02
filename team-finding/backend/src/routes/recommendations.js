import express from 'express';
import { pool } from '../db/index.js';
import { requireAuth } from '../middleware/auth.js';
import { getRecommendationsForRole } from '../services/aiRecommender.js';

const router = express.Router();
const MAX_INT32 = 2147483647;

function parsePositiveIntId(rawId) {
  if (typeof rawId !== 'string' || !/^[1-9]\d*$/.test(rawId)) {
    return null;
  }
  const parsed = Number(rawId);
  if (!Number.isSafeInteger(parsed) || parsed > MAX_INT32) {
    return null;
  }
  return parsed;
}

router.get('/projects/:id/roles/:roleId/recommendations', requireAuth, async (req, res) => {
  const projectId = parsePositiveIntId(req.params.id);
  const roleId = parsePositiveIntId(req.params.roleId);
  if (!projectId || !roleId) {
    return res.status(400).json({ message: 'Invalid project or role id' });
  }

  try {
    const { rows: projectRows } = await pool.query(
      `SELECT id, owner_id, title, goal, weekly_hours_required, status
       FROM projects
       WHERE id = $1`,
      [projectId]
    );
    if (projectRows.length === 0) {
      return res.status(404).json({ message: 'Project not found' });
    }

    const project = projectRows[0];
    if (project.owner_id !== req.user.id) {
      return res.status(403).json({ message: 'Forbidden: only project owner can view recommendations' });
    }

    const { rows: roleRows } = await pool.query(
      `SELECT id, project_id, role_name, required_skills, slots_needed, slots_filled
       FROM project_roles
       WHERE id = $1 AND project_id = $2`,
      [roleId, projectId]
    );
    if (roleRows.length === 0) {
      return res.status(404).json({ message: 'Role not found in this project' });
    }
    const role = roleRows[0];

    const { rows: candidates } = await pool.query(
      `SELECT u.id, u.name, u.major, u.academic_year, u.skills, u.goals,
              u.hours_per_week, u.availability_slots
       FROM users u
       WHERE u.id <> $1
         AND NOT EXISTS (
           SELECT 1 FROM project_members pm
           WHERE pm.project_id = $2 AND pm.user_id = u.id
         )
         AND NOT EXISTS (
           SELECT 1 FROM applications a
           WHERE a.role_id = $3 AND a.user_id = u.id AND a.status = 'pending'
         )`,
      [project.owner_id, projectId, roleId]
    );

    const result = await getRecommendationsForRole(role, project, candidates);
    return res.json(result);
  } catch (err) {
    console.error('GET /projects/:id/roles/:roleId/recommendations error:', err);
    return res.status(500).json({ message: 'Internal server error' });
  }
});

export default router;
