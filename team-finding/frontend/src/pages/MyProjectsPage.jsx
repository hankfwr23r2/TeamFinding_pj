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
  const [roles, setRoles] = useState([createEmptyRole()]);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [formSuccess, setFormSuccess] = useState('');
  const [togglingId, setTogglingId] = useState(null);

  const loadMyProjects = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiRequest('/api/projects/mine');
      setProjects(Array.isArray(data.projects) ? data.projects : []);
    } catch (err) {
      setError(err.message || 'Không thể tải danh sách dự án của bạn.');
    } finally {
      setLoading(false);
    }
  }, []);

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
          roles: formattedRoles,
        },
      });

      setTitle('');
      setDescription('');
      setGoal('');
      setWeeklyHours(10);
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
