import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../src/index.js';
import { pool } from '../src/db/index.js';

describe('Applications API (/api/projects/:id/roles/:roleId/apply, /api/projects/:id/applications, /api/applications/:appId/review)', () => {
  const uniqueSuffix = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const ownerEmail = `test_app_owner_${uniqueSuffix}@example.com`;
  const applicant1Email = `test_app_user1_${uniqueSuffix}@example.com`;
  const applicant2Email = `test_app_user2_${uniqueSuffix}@example.com`;
  const password = 'password123';

  let ownerToken = null;
  let applicant1Token = null;
  let applicant1Id = null;
  let applicant2Token = null;
  let applicant2Id = null;
  let projectId = null;
  let roleId = null;
  let firstAppId = null;
  let secondAppId = null;

  before(async () => {
    const ownerRes = await request(app).post('/api/auth/register').send({
      name: 'App Owner',
      email: ownerEmail,
      password,
    });
    assert.equal(ownerRes.status, 201);
    ownerToken = ownerRes.body.token;

    const app1Res = await request(app).post('/api/auth/register').send({
      name: 'Applicant One',
      email: applicant1Email,
      password,
    });
    assert.equal(app1Res.status, 201);
    applicant1Token = app1Res.body.token;
    applicant1Id = app1Res.body.user.id;

    const app2Res = await request(app).post('/api/auth/register').send({
      name: 'Applicant Two',
      email: applicant2Email,
      password,
    });
    assert.equal(app2Res.status, 201);
    applicant2Token = app2Res.body.token;
    applicant2Id = app2Res.body.user.id;

    const projRes = await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        title: `Application Test Project ${uniqueSuffix}`,
        description: 'Testing applications and transactional approval',
        goal: 'Hackathon',
        weekly_hours_required: 10,
        roles: [
          {
            role_name: 'Backend Engineer',
            required_skills: ['Node.js', 'PostgreSQL'],
            slots_needed: 1,
          },
        ],
      });
    assert.equal(projRes.status, 201);
    projectId = projRes.body.project.id;
    roleId = projRes.body.project.roles[0].id;
  });

  after(async () => {
    await pool.query('DELETE FROM users WHERE email IN ($1, $2, $3)', [
      ownerEmail,
      applicant1Email,
      applicant2Email,
    ]);
    await pool.end();
  });

  it('1. Valid apply -> 201', async () => {
    const res = await request(app)
      .post(`/api/projects/${projectId}/roles/${roleId}/apply`)
      .set('Authorization', `Bearer ${applicant1Token}`)
      .send({ message: 'I have strong Node.js experience.' });

    assert.equal(res.status, 201);
    assert.ok(res.body.application);
    assert.equal(res.body.application.project_id, projectId);
    assert.equal(res.body.application.role_id, roleId);
    assert.equal(res.body.application.user_id, applicant1Id);
    assert.equal(res.body.application.type, 'apply');
    assert.equal(res.body.application.status, 'pending');
    assert.equal(res.body.application.message, 'I have strong Node.js experience.');
    firstAppId = res.body.application.id;
  });

  it('2. Owner self-apply -> 400', async () => {
    const res = await request(app)
      .post(`/api/projects/${projectId}/roles/${roleId}/apply`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ message: 'Trying to apply to my own project' });

    assert.equal(res.status, 400);
    assert.ok(res.body.message);
  });

  it('3. Duplicate pending apply -> 409', async () => {
    const res = await request(app)
      .post(`/api/projects/${projectId}/roles/${roleId}/apply`)
      .set('Authorization', `Bearer ${applicant1Token}`)
      .send({ message: 'Applying again' });

    assert.equal(res.status, 409);
    assert.ok(res.body.message);
  });

  it('4. Non-owner GET /api/projects/:id/applications or PATCH /api/applications/:appId/review -> 403', async () => {
    const getRes = await request(app)
      .get(`/api/projects/${projectId}/applications`)
      .set('Authorization', `Bearer ${applicant1Token}`);

    assert.equal(getRes.status, 403);
    assert.ok(getRes.body.message);

    const patchRes = await request(app)
      .patch(`/api/applications/${firstAppId}/review`)
      .set('Authorization', `Bearer ${applicant1Token}`)
      .send({ status: 'accepted' });

    assert.equal(patchRes.status, 403);
    assert.ok(patchRes.body.message);
  });

  it('5. Owner accepts application -> 200, slots_filled increments, project_members row created', async () => {
    // Second applicant applies before the slot is filled
    const app2ApplyRes = await request(app)
      .post(`/api/projects/${projectId}/roles/${roleId}/apply`)
      .set('Authorization', `Bearer ${applicant2Token}`)
      .send({ message: 'Also interested!' });
    assert.equal(app2ApplyRes.status, 201);
    secondAppId = app2ApplyRes.body.application.id;

    // Owner lists applications
    const listRes = await request(app)
      .get(`/api/projects/${projectId}/applications`)
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(listRes.status, 200);
    assert.equal(Array.isArray(listRes.body.applications), true);
    assert.equal(listRes.body.applications.length, 2);

    // Owner accepts first application
    const reviewRes = await request(app)
      .patch(`/api/applications/${firstAppId}/review`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ status: 'accepted' });

    assert.equal(reviewRes.status, 200);
    assert.ok(reviewRes.body.application);
    assert.equal(reviewRes.body.application.status, 'accepted');

    // Verify slots_filled incremented and project_members row created
    const roleCheck = await pool.query('SELECT slots_filled, slots_needed FROM project_roles WHERE id = $1', [roleId]);
    assert.equal(roleCheck.rows[0].slots_filled, 1);
    assert.equal(roleCheck.rows[0].slots_needed, 1);

    const memberCheck = await pool.query(
      'SELECT * FROM project_members WHERE project_id = $1 AND role_id = $2 AND user_id = $3',
      [projectId, roleId, applicant1Id]
    );
    assert.equal(memberCheck.rows.length, 1);
  });

  it('6. Accepting a second application when slots_filled >= slots_needed -> 409 and slots_filled unchanged', async () => {
    const res = await request(app)
      .patch(`/api/applications/${secondAppId}/review`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ status: 'accepted' });

    assert.equal(res.status, 409);
    assert.ok(res.body.message);

    const roleCheck = await pool.query('SELECT slots_filled FROM project_roles WHERE id = $1', [roleId]);
    assert.equal(roleCheck.rows[0].slots_filled, 1);

    const memberCheck = await pool.query(
      'SELECT * FROM project_members WHERE project_id = $1 AND user_id = $2',
      [projectId, applicant2Id]
    );
    assert.equal(memberCheck.rows.length, 0);
  });
});
