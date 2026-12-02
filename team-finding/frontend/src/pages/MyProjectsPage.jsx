import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';

function createEmptyRole() {
  return {
    role_name: '',
    skillsText: '',
    slots_needed: 1,
  };
}

export default function MyProjectsPage() {
  const { user } = useAuth();
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [goal, setGoal] = useState('');
  const [weeklyHours, setWeeklyHours] = useState(10);
  const [creatorParticipation, setCreatorParticipation] = useState('leader');
  const [roles, setRoles] = useState([createEmptyRole()]);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [formSuccess, setFormSuccess] = useState('');
  const [togglingId, setTogglingId] = useState(null);
  const [applicationsByProject, setApplicationsByProject] = useState({});
  const [reviewingAppId, setReviewingAppId] = useState(null);
  const [reviewError, setReviewError] = useState('');
  const [recsByRole, setRecsByRole] = useState({});
  const [loadingRecRoleId, setLoadingRecRoleId] = useState(null);
  const [recError, setRecError] = useState('');
  const [invitingKey, setInvitingKey] = useState('');
  const [invitedKeys, setInvitedKeys] = useState({});
  const [inviteNotice, setInviteNotice] = useState('');

  const loadMyProjects = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiRequest('/api/projects/mine');
      const projectList = Array.isArray(data.projects) ? data.projects : [];
      setProjects(projectList);

      const ownedProjects = user
        ? projectList.filter((project) => project.owner_id === user.id)
        : [];
      if (ownedProjects.length > 0) {
        const entries = await Promise.all(
          ownedProjects.map(async (project) => {
            try {
              const appData = await apiRequest(`/api/projects/${project.id}/applications`);
              return [project.id, Array.isArray(appData.applications) ? appData.applications : []];
            } catch {
              return [project.id, []];
            }
          })
        );
        setApplicationsByProject(Object.fromEntries(entries));
      } else {
        setApplicationsByProject({});
      }
    } catch (err) {
      setError(err.message || 'Không thể tải danh sách dự án của bạn.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadMyProjects();
  }, [loadMyProjects]);

  function handleRoleChange(index, field, value) {
    setRoles((prev) =>
      prev.map((role, idx) => (idx === index ? { ...role, [field]: value } : role))
    );
  }

  function handleAddRole() {
    setRoles((prev) => [...prev, createEmptyRole()]);
  }

  function handleRemoveRole(index) {
    setRoles((prev) => (prev.length > 1 ? prev.filter((_, idx) => idx !== index) : prev));
  }

  async function handleCreateProject(e) {
    e.preventDefault();
    setFormError('');
    setFormSuccess('');

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setFormError('Vui lòng nhập tên dự án.');
      return;
    }

    const parsedHours = Number(weeklyHours);
    if (!Number.isInteger(parsedHours) || parsedHours < 0 || parsedHours > 168) {
      setFormError('Số giờ/tuần phải là số nguyên từ 0 đến 168.');
      return;
    }

    const formattedRoles = [];
    for (const role of roles) {
      const roleName = role.role_name.trim();
      const slotsNeeded = Number(role.slots_needed);
      if (!roleName) {
        setFormError('Mỗi vị trí cần tuyển phải có tên vai trò.');
        return;
      }
      if (!Number.isInteger(slotsNeeded) || slotsNeeded <= 0) {
        setFormError('Số lượng cần tuyển cho mỗi vị trí phải >= 1.');
        return;
      }
      const requiredSkills = role.skillsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      formattedRoles.push({
        role_name: roleName,
        required_skills: requiredSkills,
        slots_needed: slotsNeeded,
      });
    }

    setSubmitting(true);
    try {
      await apiRequest('/api/projects', {
        method: 'POST',
        body: {
          title: trimmedTitle,
          description: description.trim(),
          goal: goal.trim(),
          weekly_hours_required: parsedHours,
          creator_participation: creatorParticipation,
          roles: formattedRoles,
        },
      });

      setTitle('');
      setDescription('');
      setGoal('');
      setWeeklyHours(10);
      setCreatorParticipation('leader');
      setRoles([createEmptyRole()]);
      setFormSuccess('Đã tạo dự án mới thành công.');
      await loadMyProjects();
    } catch (err) {
      setFormError(err.message || 'Không thể tạo dự án.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleStatus(project) {
    const nextStatus = project.status === 'open' ? 'closed' : 'open';
    setTogglingId(project.id);
    setError('');
    try {
      await apiRequest(`/api/projects/${project.id}/status`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
      await loadMyProjects();
    } catch (err) {
      setError(err.message || 'Không thể cập nhật trạng thái dự án.');
    } finally {
      setTogglingId(null);
    }
  }

  async function handleReviewApplication(appId, status) {
    setReviewingAppId(appId);
    setReviewError('');
    try {
      await apiRequest(`/api/applications/${appId}/review`, {
        method: 'PATCH',
        body: { status },
      });
      await loadMyProjects();
    } catch (err) {
      setReviewError(err.message || 'Không thể xử lý đơn ứng tuyển.');
    } finally {
      setReviewingAppId(null);
    }
  }

  async function handleLoadRecommendations(projectId, roleId) {
    setLoadingRecRoleId(roleId);
    setRecError('');
    setInviteNotice('');
    try {
      const data = await apiRequest(`/api/projects/${projectId}/roles/${roleId}/recommendations`);
      setRecsByRole((prev) => ({
        ...prev,
        [roleId]: {
          source: data.source || 'fallback',
          recommendations: Array.isArray(data.recommendations) ? data.recommendations : [],
        },
      }));
    } catch (err) {
      setRecError(err.message || 'Không thể tải gợi ý thành viên.');
    } finally {
      setLoadingRecRoleId(null);
    }
  }

  async function handleInviteCandidate(projectId, roleId, candidate) {
    const key = `${roleId}-${candidate.user_id}`;
    setInvitingKey(key);
    setRecError('');
    setInviteNotice('');
    try {
      await apiRequest(`/api/projects/${projectId}/roles/${roleId}/invite`, {
        method: 'POST',
        body: {
          userId: candidate.user_id,
          aiReason: candidate.reason || '',
          message: `Mời bạn tham gia dự án ở vị trí phù hợp (Điểm phù hợp: ${candidate.score}/100).`,
        },
      });
      setInvitedKeys((prev) => ({ ...prev, [key]: true }));
      setInviteNotice(`Đã gửi lời mời tới ${candidate.name}.`);
      await loadMyProjects();
    } catch (err) {
      setRecError(err.message || 'Không thể gửi lời mời.');
    } finally {
      setInvitingKey('');
    }
  }

  return (
    <div className="projects-page">
      <section className="profile-card">
        <h1>Tạo dự án mới</h1>
        <p className="muted-text">
          Đăng dự án và các vị trí đang thiếu để tìm đồng đội phù hợp.
        </p>

        {formError && <div className="error-banner">{formError}</div>}
        {formSuccess && <div className="success-banner">{formSuccess}</div>}

        <form onSubmit={handleCreateProject} className="profile-form">
          <div className="form-grid-2">
            <label className="field">
              Tên dự án *
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ví dụ: Ứng dụng tìm bạn cùng nhóm"
                required
              />
            </label>
            <label className="field">
              Mục tiêu
              <input
                type="text"
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                placeholder="Ví dụ: Đồ án môn học, Hackathon..."
              />
            </label>
          </div>

          <div className="form-grid-2">
            <label className="field">
              Số giờ cam kết / tuần
              <input
                type="number"
                min={0}
                max={168}
                value={weeklyHours}
                onChange={(e) => setWeeklyHours(e.target.value)}
              />
            </label>
            <label className="field">
              Vai trò của bạn trong dự án
              <select
                value={creatorParticipation}
                onChange={(e) => setCreatorParticipation(e.target.value)}
              >
                <option value="leader">Tham gia làm Leader (Trưởng nhóm)</option>
                <option value="member">Tham gia làm Thành viên</option>
                <option value="creator_only">Chỉ đăng dự án (không tham gia trực tiếp)</option>
              </select>
            </label>
          </div>

          <label className="field">
            Mô tả dự án
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Mô tả ý tưởng, phạm vi, công nghệ dự kiến..."
            />
          </label>

          <div className="roles-editor">
            <div className="roles-editor-header">
              <strong>Các vị trí đang thiếu *</strong>
              <button type="button" onClick={handleAddRole} className="btn-secondary">
                + Thêm vị trí
              </button>
            </div>

            {roles.map((role, index) => (
              <div key={index} className="role-editor-row">
                <label className="field">
                  Tên vị trí *
                  <input
                    type="text"
                    value={role.role_name}
                    onChange={(e) => handleRoleChange(index, 'role_name', e.target.value)}
                    placeholder="Ví dụ: Frontend Developer"
                    required
                  />
                </label>
                <label className="field">
                  Kỹ năng yêu cầu (phân cách bằng dấu phẩy)
                  <input
                    type="text"
                    value={role.skillsText}
                    onChange={(e) => handleRoleChange(index, 'skillsText', e.target.value)}
                    placeholder="React, TypeScript, CSS"
                  />
                </label>
                <label className="field role-slots-field">
                  Số lượng
                  <input
                    type="number"
                    min={1}
                    value={role.slots_needed}
                    onChange={(e) => handleRoleChange(index, 'slots_needed', e.target.value)}
                    required
                  />
                </label>
                <button
                  type="button"
                  onClick={() => handleRemoveRole(index)}
                  className="btn-secondary role-remove-btn"
                  disabled={roles.length <= 1}
                >
                  Xóa
                </button>
              </div>
            ))}
          </div>

          <div>
            <button type="submit" className="btn-primary" disabled={submitting}>
              {submitting ? 'Đang tạo dự án...' : 'Tạo dự án'}
            </button>
          </div>
        </form>
      </section>

      <section className="profile-card">
        <h2>Dự án của tôi ({projects.length})</h2>
        <p className="muted-text">
          Danh sách các dự án bạn làm chủ hoặc đã tham gia.
        </p>

        {error && <div className="error-banner">{error}</div>}
        {reviewError && <div className="error-banner">{reviewError}</div>}

        {loading ? (
          <div className="status-panel">Đang tải dự án...</div>
        ) : projects.length === 0 ? (
          <p className="muted-text" style={{ marginBottom: 0 }}>
            Bạn chưa tạo hoặc tham gia dự án nào.
          </p>
        ) : (
          <div className="my-projects-list">
            {projects.map((project) => {
              const isOwner = user && project.owner_id === user.id;
              const incomingApplications = isOwner
                ? (applicationsByProject[project.id] || []).filter((app) => app.type === 'apply')
                : [];
              return (
                <article key={project.id} className="project-card">
                  <div className="project-card-header">
                    <div>
                      <h3 className="project-card-title">
                        <Link to={`/projects/${project.id}`}>{project.title}</Link>
                      </h3>
                      <p className="project-meta">
                        {isOwner ? 'Bạn là chủ dự án' : `Chủ dự án: ${project.owner_name}`} ·{' '}
                        {project.weekly_hours_required} giờ/tuần
                        {project.goal ? ` · ${project.goal}` : ''}
                      </p>
                    </div>
                    <span
                      className={`status-badge ${
                        project.status === 'open' ? 'status-open' : 'status-closed'
                      }`}
                    >
                      {project.status === 'open' ? 'Đang mở' : 'Đã đóng'}
                    </span>
                  </div>

                  {project.roles?.length > 0 && (
                    <div className="tag-list">
                      {project.roles.map((role) => (
                        <span key={role.id} className="tag-chip">
                          {role.role_name}: {role.slots_filled}/{role.slots_needed}
                        </span>
                      ))}
                    </div>
                  )}

                  {isOwner && project.status === 'open' && project.roles?.some((r) => r.slots_filled < r.slots_needed) && (
                    <div className="applications-section">
                      <strong>Gợi ý thành viên bằng AI</strong>
                      {recError && <div className="error-banner">{recError}</div>}
                      {inviteNotice && <div className="success-banner">{inviteNotice}</div>}
                      <div className="tag-list" style={{ marginTop: '0.5rem' }}>
                        {project.roles
                          .filter((role) => role.slots_filled < role.slots_needed)
                          .map((role) => (
                            <button
                              key={role.id}
                              type="button"
                              className="btn-secondary"
                              disabled={loadingRecRoleId === role.id}
                              onClick={() => handleLoadRecommendations(project.id, role.id)}
                            >
                              {loadingRecRoleId === role.id
                                ? `Đang tìm cho ${role.role_name}...`
                                : `AI Gợi ý thành viên (${role.role_name})`}
                            </button>
                          ))}
                      </div>

                      {project.roles
                        .filter((role) => recsByRole[role.id])
                        .map((role) => {
                          const recBundle = recsByRole[role.id];
                          return (
                            <div key={`recs-${role.id}`} className="applications-list" style={{ marginTop: '0.75rem' }}>
                              <div className="application-item-header">
                                <strong>Kết quả cho vị trí: {role.role_name}</strong>
                                <span
                                  className={`status-badge ${
                                    recBundle.source === 'gemini' ? 'status-open' : 'status-closed'
                                  }`}
                                >
                                  {recBundle.source === 'gemini' ? 'Gemini AI' : 'Rule-based Fallback'}
                                </span>
                              </div>
                              {recBundle.recommendations.length === 0 ? (
                                <p className="muted-text" style={{ margin: '0.25rem 0 0' }}>
                                  Hiện chưa có ứng viên phù hợp cho vị trí này.
                                </p>
                              ) : (
                                recBundle.recommendations.map((rec) => {
                                  const key = `${role.id}-${rec.user_id}`;
                                  const alreadyInvited =
                                    invitedKeys[key] ||
                                    (applicationsByProject[project.id] || []).some(
                                      (app) =>
                                        app.role_id === role.id &&
                                        app.user_id === rec.user_id &&
                                        app.status === 'pending'
                                    );
                                  return (
                                    <div key={key} className="application-item">
                                      <div className="application-item-info">
                                        <div className="application-item-header">
                                          <strong>{rec.name}</strong>
                                          {rec.major && <span className="profile-email-badge">{rec.major}</span>}
                                          <span className="inline-meta">{rec.hours_per_week ?? 0} giờ/tuần</span>
                                          <span className="status-badge status-open">
                                            Điểm: {rec.score}/100
                                          </span>
                                        </div>
                                        {rec.skills?.length > 0 && (
                                          <div className="tag-list">
                                            {rec.skills.map((skill) => (
                                              <span key={skill} className="tag-chip">
                                                {skill}
                                              </span>
                                            ))}
                                          </div>
                                        )}
                                        {rec.reason && <p className="application-message">{rec.reason}</p>}
                                      </div>
                                      <div className="application-item-actions">
                                        <button
                                          type="button"
                                          className="btn-primary"
                                          disabled={alreadyInvited || invitingKey === key}
                                          onClick={() => handleInviteCandidate(project.id, role.id, rec)}
                                        >
                                          {alreadyInvited
                                            ? 'Đã gửi lời mời'
                                            : invitingKey === key
                                              ? 'Đang mời...'
                                              : 'Mời tham gia'}
                                        </button>
                                      </div>
                                    </div>
                                  );
                                })
                              )}
                            </div>
                          );
                        })}
                    </div>
                  )}

                  {project.members?.length > 0 && (
                    <div className="my-project-members">
                      <strong>Thành viên ({project.members.length}): </strong>
                      <span>
                        {project.members
                          .map((m) => `${m.user_name} (${m.role_name})`)
                          .join(', ')}
                      </span>
                    </div>
                  )}

                  {isOwner && (
                    <div className="applications-section">
                      <strong>Đơn ứng tuyển ({incomingApplications.length})</strong>
                      {incomingApplications.length === 0 ? (
                        <p className="muted-text" style={{ margin: '0.25rem 0 0' }}>
                          Chưa có đơn ứng tuyển nào.
                        </p>
                      ) : (
                        <div className="applications-list">
                          {incomingApplications.map((app) => (
                            <div key={app.id} className="application-item">
                              <div className="application-item-info">
                                <div className="application-item-header">
                                  <strong>{app.applicant_name}</strong>
                                  <span className="profile-email-badge">{app.role_name}</span>
                                  <span className="muted-text">
                                    {app.applicant_hours_per_week ?? 0} giờ/tuần
                                  </span>
                                  <span
                                    className={`status-badge ${
                                      app.status === 'accepted'
                                        ? 'status-open'
                                        : 'status-closed'
                                    }`}
                                  >
                                    {app.status === 'pending'
                                      ? 'Chờ duyệt'
                                      : app.status === 'accepted'
                                        ? 'Đã chấp nhận'
                                        : 'Đã từ chối'}
                                  </span>
                                </div>
                                {app.applicant_skills?.length > 0 && (
                                  <div className="tag-list">
                                    {app.applicant_skills.map((skill) => (
                                      <span key={skill} className="tag-chip">
                                        {skill}
                                      </span>
                                    ))}
                                  </div>
                                )}
                                {app.message && (
                                  <p className="application-message">“{app.message}”</p>
                                )}
                              </div>
                              {app.status === 'pending' && (
                                <div className="application-item-actions">
                                  <button
                                    type="button"
                                    className="btn-primary"
                                    disabled={reviewingAppId === app.id}
                                    onClick={() => handleReviewApplication(app.id, 'accepted')}
                                  >
                                    {reviewingAppId === app.id ? 'Đang xử lý...' : 'Chấp nhận'}
                                  </button>
                                  <button
                                    type="button"
                                    className="btn-secondary"
                                    disabled={reviewingAppId === app.id}
                                    onClick={() => handleReviewApplication(app.id, 'rejected')}
                                  >
                                    Từ chối
                                  </button>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="project-card-footer">
                    <Link to={`/projects/${project.id}`} className="btn-secondary">
                      Xem chi tiết
                    </Link>
                    {isOwner && (
                      <button
                        type="button"
                        onClick={() => handleToggleStatus(project)}
                        disabled={togglingId === project.id}
                        className="btn-secondary"
                      >
                        {togglingId === project.id
                          ? 'Đang cập nhật...'
                          : project.status === 'open'
                            ? 'Đóng tuyển thành viên'
                            : 'Mở lại tuyển thành viên'}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
