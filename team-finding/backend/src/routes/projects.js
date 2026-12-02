import express from 'express';
import { pool } from '../db/index.js';
import { requireAuth } from '../middleware/auth.js';
import { normalizeStringArray } from '../constants/profile.js';

const router = express.Router();

const MAX_INT32 = 2147483647;
const VALID_PROJECT_STATUSES = new Set(['open', 'closed']);
const VALID_CREATOR_PARTICIPATIONS = new Set(['leader', 'member', 'creator_only']);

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

function parseCreateProjectBody(body) {
  const {
    title,
    description = '',
    goal = '',
    weekly_hours_required: weeklyHoursRequired = 0,
    creator_participation: creatorParticipation = 'creator_only',
    roles,
  } = body ?? {};

  if (typeof title !== 'string' || title.trim().length === 0) {
    return { error: 'title must be a non-empty string' };
  }
  if (typeof description !== 'string') {
    return { error: 'description must be a string' };
  }
  if (typeof goal !== 'string') {
    return { error: 'goal must be a string' };
  }
  if (
    !Number.isInteger(weeklyHoursRequired) ||
    weeklyHoursRequired < 0 ||
    weeklyHoursRequired > 168
  ) {
    return { error: 'weekly_hours_required must be an integer between 0 and 168' };
  }
  if (
    typeof creatorParticipation !== 'string' ||
    !VALID_CREATOR_PARTICIPATIONS.has(creatorParticipation)
  ) {
    return { error: 'creator_participation must be leader, member, or creator_only' };
  }
  if (!Array.isArray(roles) || roles.length === 0) {
    return { error: 'roles must be a non-empty array' };
  }

  const parsedRoles = [];
  for (const role of roles) {
    if (!role || typeof role !== 'object') {
      return { error: 'Each role must be an object' };
    }
    const {
      role_name: roleName,
      required_skills: requiredSkills = [],
      slots_needed: slotsNeeded,
    } = role;

    if (typeof roleName !== 'string' || roleName.trim().length === 0) {
      return { error: 'Each role must have a non-empty role_name' };
    }
    if (!Array.isArray(requiredSkills) || requiredSkills.some((s) => typeof s !== 'string')) {
      return { error: 'required_skills must be an array of strings' };
    }
    if (!Number.isInteger(slotsNeeded) || slotsNeeded <= 0) {
      return { error: 'slots_needed must be an integer greater than 0' };
    }

    parsedRoles.push({
      roleName: roleName.trim(),
      requiredSkills: normalizeStringArray(requiredSkills),
      slotsNeeded,
    });
  }

  return {
    data: {
      title: title.trim(),
      description: description.trim(),
      goal: goal.trim(),
      weeklyHoursRequired,
      creatorParticipation,
      roles: parsedRoles,
    },
  };
}

async function fetchRolesByProjectIds(projectIds) {
  const map = new Map();
  if (projectIds.length === 0) return map;

  const { rows } = await pool.query(
    `SELECT id, project_id, role_name, required_skills, slots_needed, slots_filled
     FROM project_roles
     WHERE project_id = ANY($1::int[])
     ORDER BY id ASC`,
    [projectIds]
  );

  for (const row of rows) {
    const list = map.get(row.project_id) ?? [];
    list.push({
      id: row.id,
      role_name: row.role_name,
      required_skills: row.required_skills,
      slots_needed: row.slots_needed,
      slots_filled: row.slots_filled,
    });
    map.set(row.project_id, list);
  }
  return map;
}

async function fetchMembersByProjectIds(projectIds, includeEmail = false) {
  const map = new Map();
  if (projectIds.length === 0) return map;

  const emailColumn = includeEmail ? ', u.email AS user_email' : '';
  const { rows } = await pool.query(
    `SELECT pm.id, pm.project_id, pm.user_id, pm.role_id, pm.joined_at,
            u.name AS user_name${emailColumn},
            pr.role_name
     FROM project_members pm
     JOIN users u ON u.id = pm.user_id
     JOIN project_roles pr ON pr.id = pm.role_id
     WHERE pm.project_id = ANY($1::int[])
     ORDER BY pm.joined_at ASC, pm.id ASC`,
    [projectIds]
  );

  for (const row of rows) {
    const list = map.get(row.project_id) ?? [];
    const member = {
      id: row.id,
      user_id: row.user_id,
      role_id: row.role_id,
      role_name: row.role_name,
      user_name: row.user_name,
      joined_at: row.joined_at,
    };
    if (includeEmail) {
      member.user_email = row.user_email;
    }
    list.push(member);
    map.set(row.project_id, list);
  }
  return map;
}

/**
 * Creates a new project and its missing roles inside a PostgreSQL transaction.
 */
router.post('/', requireAuth, async (req, res) => {
  const parsed = parseCreateProjectBody(req.body);
  if (parsed.error) {
    return res.status(400).json({ message: parsed.error });
  }

  const { title, description, goal, weeklyHoursRequired, creatorParticipation, roles } = parsed.data;
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const projectResult = await client.query(
      `INSERT INTO projects (owner_id, title, description, goal, weekly_hours_required)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, owner_id, title, description, goal, weekly_hours_required, status, created_at`,
      [req.user.id, title, description, goal, weeklyHoursRequired]
    );
    const projectRow = projectResult.rows[0];

    const insertedRoles = [];
    if (creatorParticipation === 'leader' || creatorParticipation === 'member') {
      const creatorRoleLabel = creatorParticipation === 'leader' ? 'Leader' : 'Member';
      const creatorRoleRes = await client.query(
        `INSERT INTO project_roles (project_id, role_name, required_skills, slots_needed, slots_filled)
         VALUES ($1, $2, $3::text[], 1, 1)
         RETURNING id, role_name, required_skills, slots_needed, slots_filled`,
        [projectRow.id, creatorRoleLabel, []]
      );
      const creatorRoleRow = creatorRoleRes.rows[0];
      insertedRoles.push(creatorRoleRow);
      await client.query(
        `INSERT INTO project_members (project_id, role_id, user_id)
         VALUES ($1, $2, $3)`,
        [projectRow.id, creatorRoleRow.id, req.user.id]
      );
    }

    for (const role of roles) {
      const roleResult = await client.query(
        `INSERT INTO project_roles (project_id, role_name, required_skills, slots_needed)
         VALUES ($1, $2, $3::text[], $4)
         RETURNING id, role_name, required_skills, slots_needed, slots_filled`,
        [projectRow.id, role.roleName, role.requiredSkills, role.slotsNeeded]
      );
      insertedRoles.push(roleResult.rows[0]);
    }

    const ownerResult = await client.query(
      'SELECT name FROM users WHERE id = $1',
      [req.user.id]
    );

    await client.query('COMMIT');

    return res.status(201).json({
      project: {
        ...projectRow,
        owner_name: ownerResult.rows[0]?.name ?? '',
        roles: insertedRoles,
      },
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Create project error:', err);
    return res.status(500).json({ message: 'Internal server error' });
  } finally {
    client.release();
  }
});

/**
 * Lists projects with optional status, skill, goal, and keyword filters.
 */
router.get('/', requireAuth, async (req, res) => {
  const statusParam = typeof req.query.status === 'string' ? req.query.status.trim() : 'open';
  const status = statusParam.length > 0 ? statusParam : 'open';

  if (status !== 'all' && !VALID_PROJECT_STATUSES.has(status)) {
    return res.status(400).json({ message: 'status must be open, closed, or all' });
  }

  const skill = typeof req.query.skill === 'string' ? req.query.skill.trim() : '';
  const goal = typeof req.query.goal === 'string' ? req.query.goal.trim() : '';
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';

  const conditions = [];
  const params = [];

  if (status !== 'all') {
    params.push(status);
    conditions.push(`p.status = $${params.length}`);
  }

  if (skill.length > 0) {
    params.push(`%${skill}%`);
    conditions.push(
      `EXISTS (
         SELECT 1 FROM project_roles pr
         WHERE pr.project_id = p.id
           AND EXISTS (
             SELECT 1 FROM unnest(pr.required_skills) s
             WHERE s ILIKE $${params.length}
           )
       )`
    );
  }

  if (goal.length > 0) {
    params.push(`%${goal}%`);
    conditions.push(`p.goal ILIKE $${params.length}`);
  }

  if (q.length > 0) {
    params.push(`%${q}%`);
    conditions.push(`(p.title ILIKE $${params.length} OR p.description ILIKE $${params.length})`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  try {
    const { rows: projectRows } = await pool.query(
      `SELECT p.id, p.owner_id, u.name AS owner_name, p.title, p.description,
              p.goal, p.weekly_hours_required, p.status, p.created_at
       FROM projects p
       JOIN users u ON u.id = p.owner_id
       ${whereClause}
       ORDER BY p.created_at DESC, p.id DESC`,
      params
    );

    const projectIds = projectRows.map((p) => p.id);
    const rolesMap = await fetchRolesByProjectIds(projectIds);

    const projects = projectRows.map((p) => ({
      ...p,
      roles: rolesMap.get(p.id) ?? [],
    }));

    return res.status(200).json({ projects });
  } catch (err) {
    console.error('List projects error:', err);
    return res.status(500).json({ message: 'Internal server error' });
  }
});

/**
 * Lists projects owned by or joined by the authenticated user.
 */
router.get('/mine', requireAuth, async (req, res) => {
  try {
    const { rows: projectRows } = await pool.query(
      `SELECT p.id, p.owner_id, u.name AS owner_name, p.title, p.description,
              p.goal, p.weekly_hours_required, p.status, p.created_at
       FROM projects p
       JOIN users u ON u.id = p.owner_id
       WHERE p.owner_id = $1
          OR EXISTS (
            SELECT 1 FROM project_members pm
            WHERE pm.project_id = p.id AND pm.user_id = $1
          )
       ORDER BY p.created_at DESC, p.id DESC`,
      [req.user.id]
    );

    const projectIds = projectRows.map((p) => p.id);
    const [rolesMap, membersMap] = await Promise.all([
      fetchRolesByProjectIds(projectIds),
      fetchMembersByProjectIds(projectIds, true),
    ]);

    const projects = projectRows.map((p) => ({
      ...p,
      roles: rolesMap.get(p.id) ?? [],
      members: membersMap.get(p.id) ?? [],
    }));

    return res.status(200).json({ projects });
  } catch (err) {
    console.error('List my projects error:', err);
    return res.status(500).json({ message: 'Internal server error' });
  }
});

/**
 * Returns full details of a single project including roles and members.
 */
router.get('/:id', requireAuth, async (req, res) => {
  const projectId = parsePositiveIntId(req.params.id);
  if (!projectId) {
    return res.status(400).json({ message: 'Invalid project id' });
  }

  try {
    const { rows } = await pool.query(
      `SELECT p.id, p.owner_id, u.name AS owner_name, p.title, p.description,
              p.goal, p.weekly_hours_required, p.status, p.created_at
       FROM projects p
       JOIN users u ON u.id = p.owner_id
       WHERE p.id = $1`,
      [projectId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: 'Project not found' });
    }

    const [rolesMap, membersMap] = await Promise.all([
      fetchRolesByProjectIds([projectId]),
      fetchMembersByProjectIds([projectId], false),
    ]);

    return res.status(200).json({
      project: {
        ...rows[0],
        roles: rolesMap.get(projectId) ?? [],
        members: membersMap.get(projectId) ?? [],
      },
    });
  } catch (err) {
    console.error('Get project detail error:', err);
    return res.status(500).json({ message: 'Internal server error' });
  }
});

/**
 * Updates a project's open/closed status (owner only).
 */
router.patch('/:id/status', requireAuth, async (req, res) => {
  const projectId = parsePositiveIntId(req.params.id);
  if (!projectId) {
    return res.status(400).json({ message: 'Invalid project id' });
  }

  const { status } = req.body ?? {};
  if (typeof status !== 'string' || !VALID_PROJECT_STATUSES.has(status)) {
    return res.status(400).json({ message: 'status must be open or closed' });
  }

  try {
    const existingResult = await pool.query(
      'SELECT id, owner_id FROM projects WHERE id = $1',
      [projectId]
    );

    if (existingResult.rows.length === 0) {
      return res.status(404).json({ message: 'Project not found' });
    }

    if (existingResult.rows[0].owner_id !== req.user.id) {
      return res.status(403).json({ message: 'Forbidden: only the project owner can update status' });
    }

    const { rows } = await pool.query(
      `UPDATE projects
       SET status = $1
       WHERE id = $2
       RETURNING id, owner_id, title, description, goal, weekly_hours_required, status, created_at`,
      [status, projectId]
    );

    return res.status(200).json({ project: rows[0] });
  } catch (err) {
    console.error('Update project status error:', err);
    return res.status(500).json({ message: 'Internal server error' });
  }
});

export default router;
