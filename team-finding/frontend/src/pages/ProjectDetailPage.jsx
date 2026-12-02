import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { apiRequest } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';

export default function ProjectDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const [project, setProject] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [messagesByRole, setMessagesByRole] = useState({});
  const [applyingRoleId, setApplyingRoleId] = useState(null);
  const [applyFeedback, setApplyFeedback] = useState({});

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

  async function handleApply(roleId) {
    setApplyingRoleId(roleId);
    setApplyFeedback((prev) => ({ ...prev, [roleId]: null }));
    try {
      const message = (messagesByRole[roleId] || '').trim();
      await apiRequest(`/api/projects/${id}/roles/${roleId}/apply`, {
        method: 'POST',
        body: { message },
      });
      setMessagesByRole((prev) => ({ ...prev, [roleId]: '' }));
      setApplyFeedback((prev) => ({
        ...prev,
        [roleId]: {
          type: 'success',
          text: 'Đã gửi đơn ứng tuyển thành công! Chờ chủ dự án xét duyệt.',
        },
      }));
    } catch (err) {
      setApplyFeedback((prev) => ({
        ...prev,
        [roleId]: {
          type: 'error',
          text: err.message || 'Không thể gửi đơn ứng tuyển.',
        },
      }));
    } finally {
      setApplyingRoleId(null);
    }
  }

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
  const isOwner = Boolean(user && project.owner_id === user.id);
  const isMember = Boolean(user && members.some((m) => m.user_id === user.id));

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
              const canApply = Boolean(user && !isOwner && !isMember && project.status === 'open' && !isFull);
              const feedback = applyFeedback[role.id];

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
                    {feedback && (
                      <div
                        className={feedback.type === 'success' ? 'success-banner' : 'error-banner'}
                        style={{ marginTop: '0.625rem', marginBottom: 0 }}
                      >
                        {feedback.text}
                      </div>
                    )}
                  </div>
                  <div className="role-detail-action">
                    {canApply ? (
                      <div className="role-apply-box">
                        <input
                          type="text"
                          value={messagesByRole[role.id] || ''}
                          onChange={(e) =>
                            setMessagesByRole((prev) => ({
                              ...prev,
                              [role.id]: e.target.value,
                            }))
                          }
                          placeholder="Lời nhắn giới thiệu ngắn..."
                          aria-label={`Lời nhắn ứng tuyển ${role.role_name}`}
                          className="role-apply-input"
                        />
                        <button
                          type="button"
                          className="btn-primary"
                          onClick={() => handleApply(role.id)}
                          disabled={applyingRoleId === role.id}
                        >
                          {applyingRoleId === role.id ? 'Đang gửi...' : 'Ứng tuyển vai trò này'}
                        </button>
                      </div>
                    ) : (
                      <span className="muted-text">
                        {isOwner
                          ? 'Bạn là chủ dự án'
                          : isMember
                            ? 'Bạn đã là thành viên'
                            : isFull
                              ? 'Đã đủ chỗ'
                              : project.status !== 'open'
                                ? 'Dự án đã đóng'
                                : ''}
                      </span>
                    )}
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
