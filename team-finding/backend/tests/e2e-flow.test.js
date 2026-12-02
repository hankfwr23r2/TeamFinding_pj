import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../src/index.js';
import { pool } from '../src/db/index.js';

describe('E2E Team Finding MVP Flow', () => {
  const uniqueSuffix = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const ownerEmail = `e2e_owner_${uniqueSuffix}@example.com`;
  const applicantEmail = `e2e_applicant_${uniqueSuffix}@example.com`;
  const candidateEmail = `e2e_candidate_${uniqueSuffix}@example.com`;
  const password = 'password123';

  let ownerToken = null;
  let ownerId = null;
  let userBToken = null;
  let userBId = null;
  let userCToken = null;
  let userCId = null;
  let projectId = null;
  let role1Id = null;
  let role2Id = null;
  let applyAppId = null;
  let inviteAppId = null;
  let aiReasonForC = null;

  after(async () => {
    await pool.query('DELETE FROM users WHERE email IN ($1, $2, $3)', [
      ownerEmail,
      applicantEmail,
      candidateEmail,
    ]);
    await pool.end();
  });

  it('completes the full two-way team finding lifecycle', async () => {
    // 1. Register User A (owner), User B (applicant), User C (candidate)
    const regA = await request(app).post('/api/auth/register').send({
      name: 'E2E Owner A',
      email: ownerEmail,
      password,
    });
    assert.equal(regA.status, 201);
    ownerToken = regA.body.token;
    ownerId = regA.body.user.id;

    const regB = await request(app).post('/api/auth/register').send({
      name: 'E2E Applicant B',
      email: applicantEmail,
      password,
    });
    assert.equal(regB.status, 201);
    userBToken = regB.body.token;
    userBId = regB.body.user.id;

    const regC = await request(app).post('/api/auth/register').send({
      name: 'E2E Candidate C',
      email: candidateEmail,
      password,
    });
    assert.equal(regC.status, 201);
    userCToken = regC.body.token;
    userCId = regC.body.user.id;

    // 2. User B and User C update profiles
    const profB = await request(app)
      .put('/api/profiles/me')
      .set('Authorization', `Bearer ${userBToken}`)
      .send({
        major: 'Software Engineering',
        academic_year: 'Year 3',
        skills: ['React', 'TypeScript', 'CSS'],
        goals: ['Hackathon'],
        hours_per_week: 12,
        availability_slots: ['mon_evening', 'wed_evening'],
      });
    assert.equal(profB.status, 200);
    assert.deepEqual(profB.body.user.skills, ['React', 'TypeScript', 'CSS']);

    const profC = await request(app)
      .put('/api/profiles/me')
      .set('Authorization', `Bearer ${userCToken}`)
      .send({
        major: 'Computer Science',
        academic_year: 'Year 4',
        skills: ['Node.js', 'PostgreSQL', 'Docker'],
        goals: ['Hackathon', 'Startup'],
        hours_per_week: 15,
        availability_slots: ['mon_evening', 'tue_evening', 'thu_evening'],
      });
    assert.equal(profC.status, 200);
    assert.deepEqual(profC.body.user.skills, ['Node.js', 'PostgreSQL', 'Docker']);

    // 3. User A creates a project with 2 roles
    const createProj = await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        title: `E2E Project ${uniqueSuffix}`,
        description: 'End-to-end verification project for two-way team finding',
        goal: 'Hackathon',
        weekly_hours_required: 10,
        roles: [
          {
            role_name: 'Frontend Engineer',
            required_skills: ['React', 'TypeScript'],
            slots_needed: 1,
          },
          {
            role_name: 'Backend Engineer',
            required_skills: ['Node.js', 'PostgreSQL'],
            slots_needed: 1,
          },
        ],
      });
    assert.equal(createProj.status, 201);
    projectId = createProj.body.project.id;
    assert.equal(createProj.body.project.roles.length, 2);
    role1Id = createProj.body.project.roles[0].id;
    role2Id = createProj.body.project.roles[1].id;

    // 4. User B searches/filters projects, inspects detail, and applies to Role 1
    const searchRes = await request(app)
      .get('/api/projects')
      .query({ skill: 'React', q: uniqueSuffix })
      .set('Authorization', `Bearer ${userBToken}`);
    assert.equal(searchRes.status, 200);
    assert.ok(Array.isArray(searchRes.body.projects));
    assert.equal(searchRes.body.projects.length, 1);
    assert.equal(searchRes.body.projects[0].id, projectId);

    const detailResB = await request(app)
      .get(`/api/projects/${projectId}`)
      .set('Authorization', `Bearer ${userBToken}`);
    assert.equal(detailResB.status, 200);
    assert.equal(detailResB.body.project.id, projectId);
    assert.equal(detailResB.body.project.roles.length, 2);

    const applyRes = await request(app)
      .post(`/api/projects/${projectId}/roles/${role1Id}/apply`)
      .set('Authorization', `Bearer ${userBToken}`)
      .send({ message: 'Excited to build the React frontend!' });
    assert.equal(applyRes.status, 201);
    assert.equal(applyRes.body.application.type, 'apply');
    assert.equal(applyRes.body.application.status, 'pending');
    applyAppId = applyRes.body.application.id;

    // 5. User A lists project applications and accepts User B
    const listAppsRes = await request(app)
      .get(`/api/projects/${projectId}/applications`)
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(listAppsRes.status, 200);
    assert.ok(Array.isArray(listAppsRes.body.applications));
    const bApp = listAppsRes.body.applications.find((a) => a.id === applyAppId);
    assert.ok(bApp);
    assert.equal(bApp.user_id, userBId);

    const acceptBRes = await request(app)
      .patch(`/api/applications/${applyAppId}/review`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ status: 'accepted' });
    assert.equal(acceptBRes.status, 200);
    assert.equal(acceptBRes.body.application.status, 'accepted');

    // 6. User A requests AI recommendations for Role 2, verifies User B is excluded and User C appears with non-empty reason
    const recRes = await request(app)
      .get(`/api/projects/${projectId}/roles/${role2Id}/recommendations`)
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(recRes.status, 200);
    assert.ok(Array.isArray(recRes.body.recommendations));

    const recIds = recRes.body.recommendations.map((r) => r.user_id);
    assert.equal(recIds.includes(ownerId), false);
    assert.equal(recIds.includes(userBId), false);

    const recC = recRes.body.recommendations.find((r) => r.user_id === userCId);
    assert.ok(recC, 'Expected User C to appear in recommendations for Role 2');
    assert.equal(typeof recC.reason, 'string');
    assert.ok(recC.reason.trim().length > 0);
    aiReasonForC = recC.reason;

    // 7. User A invites User C to Role 2
    const inviteRes = await request(app)
      .post(`/api/projects/${projectId}/roles/${role2Id}/invite`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        userId: userCId,
        aiReason: aiReasonForC,
        message: 'Join us as Backend Engineer!',
      });
    assert.equal(inviteRes.status, 201);
    assert.equal(inviteRes.body.application.type, 'invite');
    assert.equal(inviteRes.body.application.status, 'pending');
    assert.equal(inviteRes.body.application.ai_reason, aiReasonForC);
    inviteAppId = inviteRes.body.application.id;

    // 8. User C checks GET /api/applications/me and accepts the invite
    const meAppsRes = await request(app)
      .get('/api/applications/me')
      .set('Authorization', `Bearer ${userCToken}`);
    assert.equal(meAppsRes.status, 200);
    const cInvite = meAppsRes.body.applications.find((a) => a.id === inviteAppId);
    assert.ok(cInvite);
    assert.equal(cInvite.type, 'invite');
    assert.equal(cInvite.status, 'pending');

    const respondRes = await request(app)
      .patch(`/api/applications/${inviteAppId}/respond`)
      .set('Authorization', `Bearer ${userCToken}`)
      .send({ status: 'accepted' });
    assert.equal(respondRes.status, 200);
    assert.equal(respondRes.body.application.status, 'accepted');

    // 9. Verify GET /api/projects/:id returns both User B and User C in members, and both roles have slots_filled === 1
    const finalProjRes = await request(app)
      .get(`/api/projects/${projectId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(finalProjRes.status, 200);

    const finalProject = finalProjRes.body.project;
    assert.equal(finalProject.roles.length, 2);
    for (const role of finalProject.roles) {
      assert.equal(role.slots_filled, 1);
    }

    assert.ok(Array.isArray(finalProject.members));
    const memberUserIds = finalProject.members.map((m) => m.user_id);
    assert.equal(memberUserIds.includes(userBId), true);
    assert.equal(memberUserIds.includes(userCId), true);
  });
});
