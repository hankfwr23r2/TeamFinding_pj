import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../src/index.js';
import { pool } from '../src/db/index.js';

describe('Projects API (/api/projects)', () => {
  const uniqueSuffix = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const ownerEmail = `test_proj_owner_${uniqueSuffix}@example.com`;
  const otherEmail = `test_proj_other_${uniqueSuffix}@example.com`;
  const password = 'password123';

  let ownerToken = null;
  let ownerId = null;
  let otherToken = null;
  let createdProjectId = null;
  let secondaryProjectId = null;

  before(async () => {
    const ownerRes = await request(app).post('/api/auth/register').send({
      name: 'Project Owner',
      email: ownerEmail,
      password,
    });
    assert.equal(ownerRes.status, 201);
    ownerToken = ownerRes.body.token;
    ownerId = ownerRes.body.user.id;

    const otherRes = await request(app).post('/api/auth/register').send({
      name: 'Other User',
      email: otherEmail,
      password,
    });
    assert.equal(otherRes.status, 201);
    otherToken = otherRes.body.token;
  });

  after(async () => {
    await pool.query('DELETE FROM users WHERE email IN ($1, $2)', [ownerEmail, otherEmail]);
    await pool.end();
  });

  it('POST /api/projects creates project + multiple roles (201)', async () => {
    const res = await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        title: `Team Finding App ${uniqueSuffix}`,
        description: 'A platform to match students for course projects.',
        goal: 'Đồ án môn học',
        weekly_hours_required: 12,
        roles: [
          {
            role_name: 'Frontend Developer',
            required_skills: ['React', 'CSS', '  React '],
            slots_needed: 2,
          },
          {
            role_name: 'Backend Developer',
            required_skills: ['Node.js', 'PostgreSQL'],
            slots_needed: 1,
          },
        ],
      });

    assert.equal(res.status, 201);
    assert.ok(res.body.project);
    const project = res.body.project;
    createdProjectId = project.id;

    assert.equal(project.owner_id, ownerId);
    assert.equal(project.owner_name, 'Project Owner');
    assert.equal(project.title, `Team Finding App ${uniqueSuffix}`);
    assert.equal(project.goal, 'Đồ án môn học');
    assert.equal(project.weekly_hours_required, 12);
    assert.equal(project.status, 'open');
    assert.equal(Array.isArray(project.roles), true);
    assert.equal(project.roles.length, 2);

    assert.equal(project.roles[0].role_name, 'Frontend Developer');
    assert.deepEqual(project.roles[0].required_skills, ['React', 'CSS']);
    assert.equal(project.roles[0].slots_needed, 2);
    assert.equal(project.roles[0].slots_filled, 0);

    assert.equal(project.roles[1].role_name, 'Backend Developer');
    assert.deepEqual(project.roles[1].required_skills, ['Node.js', 'PostgreSQL']);
    assert.equal(project.roles[1].slots_needed, 1);
    assert.equal(project.roles[1].slots_filled, 0);
  });

  it('POST /api/projects with empty roles array returns 400', async () => {
    const res = await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        title: 'Invalid Project',
        description: 'No roles provided',
        goal: 'Hackathon',
        weekly_hours_required: 10,
        roles: [],
      });

    assert.equal(res.status, 400);
    assert.ok(res.body.message);
  });

  it('GET /api/projects?skill=React filters projects accurately (200)', async () => {
    const secondRes = await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${otherToken}`)
      .send({
        title: `Data Pipeline ${uniqueSuffix}`,
        description: 'ETL scripts in Python',
        goal: 'Nghiên cứu',
        weekly_hours_required: 8,
        roles: [
          {
            role_name: 'Data Engineer',
            required_skills: ['Python', 'SQL'],
            slots_needed: 1,
          },
        ],
      });
    assert.equal(secondRes.status, 201);
    secondaryProjectId = secondRes.body.project.id;

    const filterRes = await request(app)
      .get('/api/projects')
      .query({ skill: 'react', q: uniqueSuffix })
      .set('Authorization', `Bearer ${ownerToken}`);

    assert.equal(filterRes.status, 200);
    assert.ok(Array.isArray(filterRes.body.projects));
    assert.equal(filterRes.body.projects.length, 1);
    assert.equal(filterRes.body.projects[0].id, createdProjectId);
    assert.equal(filterRes.body.projects[0].owner_name, 'Project Owner');
    assert.equal(filterRes.body.projects[0].roles.length, 2);

    const allRes = await request(app)
      .get('/api/projects')
      .query({ q: uniqueSuffix })
      .set('Authorization', `Bearer ${ownerToken}`);

    assert.equal(allRes.status, 200);
    assert.equal(allRes.body.projects.length, 2);
    const ids = allRes.body.projects.map((p) => p.id);
    assert.ok(ids.includes(createdProjectId));
    assert.ok(ids.includes(secondaryProjectId));
  });

  it('GET /api/projects/:id returns project with roles and members (200), and 404 for missing id', async () => {
    const res = await request(app)
      .get(`/api/projects/${createdProjectId}`)
      .set('Authorization', `Bearer ${otherToken}`);

    assert.equal(res.status, 200);
    assert.ok(res.body.project);
    assert.equal(res.body.project.id, createdProjectId);
    assert.equal(res.body.project.owner_name, 'Project Owner');
    assert.equal(Array.isArray(res.body.project.roles), true);
    assert.equal(res.body.project.roles.length, 2);
    assert.equal(Array.isArray(res.body.project.members), true);
    assert.equal(res.body.project.members.length, 0);

    const missingRes = await request(app)
      .get('/api/projects/99999999')
      .set('Authorization', `Bearer ${otherToken}`);

    assert.equal(missingRes.status, 404);

    const invalidRes = await request(app)
      .get('/api/projects/not-an-id')
      .set('Authorization', `Bearer ${otherToken}`);

    assert.equal(invalidRes.status, 400);
  });

  it('GET /api/projects/mine returns owned projects with roles and members (200)', async () => {
    const res = await request(app)
      .get('/api/projects/mine')
      .set('Authorization', `Bearer ${ownerToken}`);

    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.body.projects));
    assert.equal(res.body.projects.length, 1);
    assert.equal(res.body.projects[0].id, createdProjectId);
    assert.equal(Array.isArray(res.body.projects[0].roles), true);
    assert.equal(Array.isArray(res.body.projects[0].members), true);
  });

  it('PATCH /api/projects/:id/status by non-owner -> 403; by owner -> 200', async () => {
    const forbiddenRes = await request(app)
      .patch(`/api/projects/${createdProjectId}/status`)
      .set('Authorization', `Bearer ${otherToken}`)
      .send({ status: 'closed' });

    assert.equal(forbiddenRes.status, 403);

    const okRes = await request(app)
      .patch(`/api/projects/${createdProjectId}/status`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ status: 'closed' });

    assert.equal(okRes.status, 200);
    assert.ok(okRes.body.project);
    assert.equal(okRes.body.project.id, createdProjectId);
    assert.equal(okRes.body.project.status, 'closed');
  });

  it('POST /api/projects with creator_participation=leader adds owner to project_members', async () => {
    const createRes = await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        title: 'Leader Included Project',
        goal: 'Capstone Project',
        weekly_hours_required: 12,
        creator_participation: 'leader',
        roles: [{ role_name: 'Backend Developer', required_skills: ['Node.js'], slots_needed: 1 }],
      });

    assert.equal(createRes.status, 201);
    const leaderProjectId = createRes.body.project.id;

    const detailRes = await request(app)
      .get(`/api/projects/${leaderProjectId}`)
      .set('Authorization', `Bearer ${ownerToken}`);

    assert.equal(detailRes.status, 200);
    assert.equal(detailRes.body.project.members.length, 1);
    assert.equal(detailRes.body.project.members[0].user_id, ownerId);
    assert.equal(detailRes.body.project.members[0].role_name, 'Leader');
  });
});
