import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { apiRequest } from '../api/client.js';

export default function ProjectDetailPage() {
  const { id } = useParams();
  const [project, setProject] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function loadProject() {
      setLoading(true);
      setError('');
      try {
        const data = await apiRequest(`/api/projects/${id}`);
        if (active) {
          setProject(data.project);
        }
      } catch (err) {
        if (active) {
          setError(err.message || 'Không thể tải thông tin dự án.');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    loadProject();
    return () => {
      active = false;
    };
  }, [id]);

  if (loading) {
    return <div className="status-panel">Đang tải chi tiết dự án...</div>;
  }

  if (error) {
    return (
      <div className="projects-page">
        <div className="error-banner">{error}</div>
        <Link to="/" className="btn-secondary">
          ← Quay lại Khám phá dự án
        </Link>
      </div>
    );
  }

  if (!project) {
    return <div className="status-panel">Không tìm thấy dự án.</div>;
  }

  const roles = Array.isArray(project.roles) ? project.roles : [];
  const members = Array.isArray(project.members) ? project.members : [];

  return (
    <div className="projects-page">
      <div className="breadcrumb-row">
        <Link to="/" className="btn-secondary">
          ← Khám phá dự án
        </Link>
        <Link to="/my-projects" className="btn-secondary">
          Dự án của tôi
        </Link>
      </div>

      <section className="profile-card">
        <div className="profile-header">
          <div>
            <h1>{project.title}</h1>
            <p className="project-meta" style={{ marginBottom: 0 }}>
              Chủ dự án: <strong>{project.owner_name}</strong> ·{' '}
              {project.weekly_hours_required} giờ/tuần
              {project.goal ? ` · Mục tiêu: ${project.goal}` : ''}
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

        <div className="project-detail-description">
          <h2>Mô tả dự án</h2>
          <p>{project.description || 'Chưa có mô tả chi tiết.'}</p>
        </div>
      </section>

      <section className="profile-card">
        <h2>Các vị trí cần tuyển ({roles.length})</h2>
        {roles.length === 0 ? (
          <p className="muted-text" style={{ marginBottom: 0 }}>
            Dự án chưa khai báo vị trí nào.
          </p>
        ) : (
          <div className="roles-detail-list">
            {roles.map((role) => {
              const isFull = role.slots_filled >= role.slots_needed;
              return (
                <div key={role.id} className="role-detail-card">
                  <div className="role-detail-info">
                    <div className="role-detail-header">
                      <strong>{role.role_name}</strong>
                      <span className="profile-email-badge">
                        Đã nhận: {role.slots_filled} / {role.slots_needed}
                      </span>
                    </div>
                    {role.required_skills?.length > 0 ? (
                      <div className="tag-list">
                        {role.required_skills.map((skill) => (
                          <span key={skill} className="tag-chip">
                            {skill}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="muted-text" style={{ margin: '0.375rem 0 0' }}>
                        Không yêu cầu kỹ năng cụ thể
                      </p>
                    )}
                  </div>
                  <div className="role-detail-action">
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled
                      title="Tính năng ứng tuyển sẽ được kích hoạt ở bước tiếp theo"
                    >
                      {isFull ? 'Đã đủ chỗ' : 'Ứng tuyển (Sắp ra mắt)'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="profile-card">
        <h2>Thành viên hiện tại ({members.length})</h2>
        {members.length === 0 ? (
          <p className="muted-text" style={{ marginBottom: 0 }}>
            Chưa có thành viên nào tham gia.
          </p>
        ) : (
          <ul className="member-list">
            {members.map((member) => (
              <li key={`${member.user_id}-${member.role_id}`} className="member-item">
                <div>
                  <strong>{member.user_name}</strong>
                  <span className="muted-text"> — {member.role_name}</span>
                </div>
                {member.joined_at && (
                  <span className="muted-text">
                    Tham gia: {new Date(member.joined_at).toLocaleDateString('vi-VN')}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
