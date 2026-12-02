import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../api/client.js';

export default function ExploreProjectsPage() {
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [q, setQ] = useState('');
  const [skill, setSkill] = useState('');
  const [goal, setGoal] = useState('');

  const fetchProjects = useCallback(async (filters = {}) => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (filters.q?.trim()) params.set('q', filters.q.trim());
      if (filters.skill?.trim()) params.set('skill', filters.skill.trim());
      if (filters.goal?.trim()) params.set('goal', filters.goal.trim());

      const queryString = params.toString();
      const path = queryString ? `/api/projects?${queryString}` : '/api/projects';
      const data = await apiRequest(path);
      setProjects(Array.isArray(data.projects) ? data.projects : []);
    } catch (err) {
      setError(err.message || 'Không thể tải danh sách dự án.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchProjects();
  }, [fetchProjects]);

  function handleSearchSubmit(e) {
    e.preventDefault();
    fetchProjects({ q, skill, goal });
  }

  function handleResetFilters() {
    setQ('');
    setSkill('');
    setGoal('');
    fetchProjects({});
  }

  return (
    <div className="projects-page">
      <section className="profile-card">
        <div className="profile-header">
          <div>
            <h1>Khám phá dự án FPT</h1>
            <p className="muted-text" style={{ marginBottom: 0 }}>
              Tìm kiếm nhóm đồ án môn học (SWP391, EXE101, Capstone) và các dự án sinh viên đang thiếu thành viên.
            </p>
          </div>
          <Link to="/my-projects" className="btn-primary">
            + Tạo dự án mới
          </Link>
        </div>

        <form onSubmit={handleSearchSubmit} className="filter-bar">
          <label className="field">
            Từ khóa (tiêu đề / mô tả)
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Ví dụ: AI, Web, Mobile..."
            />
          </label>
          <label className="field">
            Kỹ năng cần tìm
            <input
              type="text"
              value={skill}
              onChange={(e) => setSkill(e.target.value)}
              placeholder="Ví dụ: React, Python..."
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
          <div className="filter-actions">
            <button type="submit" className="btn-primary">
              Tìm kiếm
            </button>
            <button type="button" onClick={handleResetFilters} className="btn-secondary">
              Xóa bộ lọc
            </button>
          </div>
        </form>
      </section>

      {error && <div className="error-banner">{error}</div>}

      {loading ? (
        <div className="status-panel">Đang tải danh sách dự án...</div>
      ) : projects.length === 0 ? (
        <div className="status-panel">
          <p className="muted-text" style={{ marginBottom: 0 }}>
            Không tìm thấy dự án nào phù hợp với bộ lọc hiện tại.
          </p>
        </div>
      ) : (
        <div className="project-grid">
          {projects.map((project) => {
            const missingRoles = (project.roles || []).filter(
              (r) => r.slots_needed - r.slots_filled > 0
            );
            return (
              <article key={project.id} className="project-card">
                <div className="project-card-header">
                  <div>
                    <h2 className="project-card-title">
                      <Link to={`/projects/${project.id}`}>{project.title}</Link>
                    </h2>
                    <p className="project-meta">
                      Chủ dự án: <strong>{project.owner_name}</strong> ·{' '}
                      {project.weekly_hours_required} giờ/tuần
                    </p>
                  </div>
                  {project.goal && <span className="profile-email-badge">{project.goal}</span>}
                </div>

                {project.description && (
                  <p className="project-description">{project.description}</p>
                )}

                <div className="project-roles-summary">
                  <strong className="roles-label">Vị trí đang cần:</strong>
                  {missingRoles.length === 0 ? (
                    <span className="muted-text">Đã đủ thành viên</span>
                  ) : (
                    <ul className="role-pill-list">
                      {missingRoles.map((role) => {
                        const remaining = role.slots_needed - role.slots_filled;
                        return (
                          <li key={role.id} className="role-pill-item">
                            <span className="role-pill-name">
                              {role.role_name} (còn {remaining} chỗ)
                            </span>
                            {role.required_skills?.length > 0 && (
                              <span className="role-pill-skills">
                                {role.required_skills.join(', ')}
                              </span>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                <div className="project-card-footer">
                  <Link to={`/projects/${project.id}`} className="btn-secondary">
                    Xem chi tiết
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
