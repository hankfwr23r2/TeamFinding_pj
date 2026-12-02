import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';

const PRESET_GOALS = [
  'Đồ án môn học (SWP391 / EXE)',
  'Capstone Project',
  'Hackathon / Cuộc thi',
  'Khởi nghiệp / MVP',
  'CLB & Hoạt động sinh viên',
  'Nghiên cứu khoa học',
];

const DAYS = [
  { key: 'mon', label: 'T2' },
  { key: 'tue', label: 'T3' },
  { key: 'wed', label: 'T4' },
  { key: 'thu', label: 'T5' },
  { key: 'fri', label: 'T6' },
  { key: 'sat', label: 'T7' },
  { key: 'sun', label: 'CN' },
];

const PERIODS = [
  { key: 'morning', label: 'Sáng' },
  { key: 'afternoon', label: 'Chiều' },
  { key: 'evening', label: 'Tối' },
];

function profileToFormState(profile) {
  return {
    name: profile?.name ?? '',
    major: profile?.major ?? '',
    academic_year: profile?.academic_year ?? '',
    bio: profile?.bio ?? '',
    skills: Array.isArray(profile?.skills) ? profile.skills : [],
    goals: Array.isArray(profile?.goals) ? profile.goals : [],
    hours_per_week: profile?.hours_per_week ?? 0,
    availability_slots: Array.isArray(profile?.availability_slots) ? profile.availability_slots : [],
  };
}

export default function ProfileInvitesPage() {
  const { user, refreshUser } = useAuth();

  const [form, setForm] = useState(() => profileToFormState(user));
  const [skillInput, setSkillInput] = useState('');
  const [customGoalInput, setCustomGoalInput] = useState('');
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [myApplications, setMyApplications] = useState([]);
  const [loadingApps, setLoadingApps] = useState(true);
  const [appError, setAppError] = useState('');
  const [respondingId, setRespondingId] = useState(null);

  const loadMyApplications = useCallback(async () => {
    setLoadingApps(true);
    setAppError('');
    try {
      const data = await apiRequest('/api/applications/me');
      setMyApplications(Array.isArray(data?.applications) ? data.applications : []);
    } catch (err) {
      setAppError(err.message || 'Không thể tải danh sách lời mời và đơn ứng tuyển.');
    } finally {
      setLoadingApps(false);
    }
  }, []);

  useEffect(() => {
    let active = true;

    async function loadProfile() {
      setLoadingProfile(true);
      setError('');
      try {
        const data = await apiRequest('/api/profiles/me');
        if (active && data?.user) {
          setForm(profileToFormState(data.user));
        }
      } catch (err) {
        if (active) {
          setError(err.message || 'Không thể tải hồ sơ.');
        }
      } finally {
        if (active) {
          setLoadingProfile(false);
        }
      }
    }

    loadProfile();
    loadMyApplications();
    return () => {
      active = false;
    };
  }, [loadMyApplications]);

  async function handleRespondInvite(appId, status) {
    setRespondingId(appId);
    setAppError('');
    try {
      await apiRequest(`/api/applications/${appId}/respond`, {
        method: 'PATCH',
        body: { status },
      });
      await loadMyApplications();
    } catch (err) {
      setAppError(err.message || 'Không thể phản hồi lời mời.');
    } finally {
      setRespondingId(null);
    }
  }

  function updateField(field, value) {
    setForm((prev) => ({ ...prev, [field]: value }));
    setSuccess('');
  }

  function handleAddSkills() {
    const incoming = skillInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (incoming.length === 0) return;

    setForm((prev) => {
      const next = [...prev.skills];
      for (const skill of incoming) {
        if (!next.includes(skill)) {
          next.push(skill);
        }
      }
      return { ...prev, skills: next };
    });
    setSkillInput('');
    setSuccess('');
  }

  function handleSkillKeyDown(e) {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleAddSkills();
    }
  }

  function handleRemoveSkill(skillToRemove) {
    setForm((prev) => ({
      ...prev,
      skills: prev.skills.filter((skill) => skill !== skillToRemove),
    }));
    setSuccess('');
  }

  function handleToggleGoal(goal) {
    setForm((prev) => {
      const exists = prev.goals.includes(goal);
      return {
        ...prev,
        goals: exists ? prev.goals.filter((g) => g !== goal) : [...prev.goals, goal],
      };
    });
    setSuccess('');
  }

  function handleAddCustomGoal() {
    const trimmed = customGoalInput.trim();
    if (!trimmed) return;
    setForm((prev) => ({
      ...prev,
      goals: prev.goals.includes(trimmed) ? prev.goals : [...prev.goals, trimmed],
    }));
    setCustomGoalInput('');
    setSuccess('');
  }

  function handleToggleSlot(slotKey) {
    setForm((prev) => {
      const exists = prev.availability_slots.includes(slotKey);
      return {
        ...prev,
        availability_slots: exists
          ? prev.availability_slots.filter((s) => s !== slotKey)
          : [...prev.availability_slots, slotKey],
      };
    });
    setSuccess('');
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSuccess('');

    const trimmedName = form.name.trim();
    if (!trimmedName) {
      setError('Vui lòng nhập họ tên.');
      return;
    }

    const parsedHours = Number(form.hours_per_week);
    if (!Number.isInteger(parsedHours) || parsedHours < 0 || parsedHours > 168) {
      setError('Số giờ mỗi tuần phải là số nguyên từ 0 đến 168.');
      return;
    }

    const pendingSkills = skillInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const mergedSkills = [...form.skills];
    for (const skill of pendingSkills) {
      if (!mergedSkills.includes(skill)) {
        mergedSkills.push(skill);
      }
    }

    setSaving(true);
    try {
      const data = await apiRequest('/api/profiles/me', {
        method: 'PUT',
        body: {
          name: trimmedName,
          major: form.major.trim(),
          academic_year: form.academic_year.trim(),
          bio: form.bio.trim(),
          skills: mergedSkills,
          goals: form.goals,
          hours_per_week: parsedHours,
          availability_slots: form.availability_slots,
        },
      });

      if (data?.user) {
        setForm(profileToFormState(data.user));
      }
      setSkillInput('');
      await refreshUser({ silent: true });
      setSuccess('Đã lưu hồ sơ thành công.');
    } catch (err) {
      setError(err.message || 'Lưu hồ sơ thất bại.');
    } finally {
      setSaving(false);
    }
  }

  const customGoals = form.goals.filter((g) => !PRESET_GOALS.includes(g));

  return (
    <div className="profile-page">
      <section className="profile-card">
        <div className="profile-header">
          <div>
            <h1>Hồ sơ sinh viên</h1>
            <p className="muted-text">
              Cập nhật kỹ năng, mục tiêu, thời gian rảnh để AI và các nhóm tìm thấy bạn.
            </p>
          </div>
          {user?.email && <span className="profile-email-badge">{user.email}</span>}
        </div>

        {loadingProfile ? (
          <div className="status-inline">Đang tải hồ sơ...</div>
        ) : (
          <form onSubmit={handleSubmit} className="profile-form" noValidate>
            {error && (
              <div className="error-banner" role="alert">
                {error}
              </div>
            )}
            {success && (
              <div className="success-banner" role="status">
                {success}
              </div>
            )}

            <div className="form-grid-2">
              <label className="field">
                <span>Họ và tên *</span>
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => updateField('name', e.target.value)}
                  placeholder="Nguyễn Văn A"
                  required
                />
              </label>

              <label className="field">
                <span>Ngành học</span>
                <input
                  type="text"
                  value={form.major}
                  onChange={(e) => updateField('major', e.target.value)}
                  placeholder="Công nghệ thông tin, Khoa học dữ liệu..."
                />
              </label>

              <label className="field">
                <span>Năm học</span>
                <input
                  type="text"
                  value={form.academic_year}
                  onChange={(e) => updateField('academic_year', e.target.value)}
                  placeholder="Năm 2, Năm 3, Năm cuối..."
                />
              </label>

              <label className="field">
                <span>Số giờ cam kết mỗi tuần (0–168)</span>
                <input
                  type="number"
                  min={0}
                  max={168}
                  step={1}
                  value={form.hours_per_week}
                  onChange={(e) => updateField('hours_per_week', e.target.value)}
                />
              </label>
            </div>

            <label className="field">
              <span>Giới thiệu bản thân (Bio)</span>
              <textarea
                rows={3}
                value={form.bio}
                onChange={(e) => updateField('bio', e.target.value)}
                placeholder="Chia sẻ kinh nghiệm, định hướng vai trò hoặc dự án bạn quan tâm..."
              />
            </label>

            <div className="field">
              <span>Kỹ năng</span>
              <div className="inline-input-row">
                <input
                  type="text"
                  value={skillInput}
                  onChange={(e) => setSkillInput(e.target.value)}
                  onKeyDown={handleSkillKeyDown}
                  placeholder="Nhập kỹ năng (vd: React, Python, UI/UX) rồi nhấn Enter hoặc Thêm"
                />
                <button type="button" className="btn-secondary" onClick={handleAddSkills}>
                  Thêm
                </button>
              </div>
              {form.skills.length > 0 && (
                <div className="tag-list">
                  {form.skills.map((skill) => (
                    <span key={skill} className="tag-chip">
                      {skill}
                      <button
                        type="button"
                        className="tag-remove"
                        onClick={() => handleRemoveSkill(skill)}
                        aria-label={`Xóa kỹ năng ${skill}`}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="field">
              <span>Mục tiêu tìm nhóm</span>
              <div className="goals-checkbox-grid">
                {PRESET_GOALS.map((goal) => {
                  const checked = form.goals.includes(goal);
                  return (
                    <label key={goal} className="checkbox-pill">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => handleToggleGoal(goal)}
                      />
                      <span>{goal}</span>
                    </label>
                  );
                })}
              </div>
              <div className="inline-input-row">
                <input
                  type="text"
                  value={customGoalInput}
                  onChange={(e) => setCustomGoalInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCustomGoal();
                    }
                  }}
                  placeholder="Thêm mục tiêu khác..."
                />
                <button type="button" className="btn-secondary" onClick={handleAddCustomGoal}>
                  Thêm mục tiêu
                </button>
              </div>
              {customGoals.length > 0 && (
                <div className="tag-list">
                  {customGoals.map((goal) => (
                    <span key={goal} className="tag-chip">
                      {goal}
                      <button
                        type="button"
                        className="tag-remove"
                        onClick={() => handleToggleGoal(goal)}
                        aria-label={`Xóa mục tiêu ${goal}`}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="field">
              <div className="schedule-header-row">
                <span>Lịch rảnh hàng tuần ({form.availability_slots.length}/21 khung giờ)</span>
                <div className="schedule-presets">
                  <button
                    type="button"
                    className="btn-preset"
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        availability_slots: ['mon_evening', 'tue_evening', 'wed_evening', 'thu_evening', 'fri_evening'],
                      }))
                    }
                  >
                    Tối T2–T6
                  </button>
                  <button
                    type="button"
                    className="btn-preset"
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        availability_slots: [
                          'sat_morning', 'sat_afternoon', 'sat_evening',
                          'sun_morning', 'sun_afternoon', 'sun_evening',
                        ],
                      }))
                    }
                  >
                    Cuối tuần
                  </button>
                  <button
                    type="button"
                    className="btn-preset"
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        availability_slots: DAYS.flatMap((d) => PERIODS.map((p) => `${d.key}_${p.key}`)),
                      }))
                    }
                  >
                    Cả tuần
                  </button>
                  <button
                    type="button"
                    className="btn-preset"
                    onClick={() => setForm((prev) => ({ ...prev, availability_slots: [] }))}
                  >
                    Xóa hết
                  </button>
                </div>
              </div>
              <div className="availability-grid-wrapper">
                <table className="availability-grid">
                  <thead>
                    <tr>
                      <th>Buổi / Thứ</th>
                      {DAYS.map((day) => (
                        <th key={day.key}>
                          <button
                            type="button"
                            className="grid-header-btn"
                            title={`Bật/tắt cả ${day.label}`}
                            onClick={() => {
                              const daySlots = PERIODS.map((p) => `${day.key}_${p.key}`);
                              setForm((prev) => {
                                const allSelected = daySlots.every((s) => prev.availability_slots.includes(s));
                                const next = allSelected
                                  ? prev.availability_slots.filter((s) => !daySlots.includes(s))
                                  : Array.from(new Set([...prev.availability_slots, ...daySlots]));
                                return { ...prev, availability_slots: next };
                              });
                            }}
                          >
                            {day.label}
                          </button>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {PERIODS.map((period) => (
                      <tr key={period.key}>
                        <th scope="row">
                          <button
                            type="button"
                            className="grid-header-btn"
                            title={`Bật/tắt tất cả buổi ${period.label}`}
                            onClick={() => {
                              const periodSlots = DAYS.map((d) => `${d.key}_${period.key}`);
                              setForm((prev) => {
                                const allSelected = periodSlots.every((s) => prev.availability_slots.includes(s));
                                const next = allSelected
                                  ? prev.availability_slots.filter((s) => !periodSlots.includes(s))
                                  : Array.from(new Set([...prev.availability_slots, ...periodSlots]));
                                return { ...prev, availability_slots: next };
                              });
                            }}
                          >
                            {period.label}
                          </button>
                        </th>
                        {DAYS.map((day) => {
                          const slotKey = `${day.key}_${period.key}`;
                          const active = form.availability_slots.includes(slotKey);
                          return (
                            <td key={slotKey}>
                              <button
                                type="button"
                                className={`slot-toggle ${active ? 'slot-toggle-active' : ''}`}
                                aria-pressed={active}
                                onClick={() => handleToggleSlot(slotKey)}
                              >
                                {active ? 'Rảnh' : '—'}
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="form-actions">
              <button type="submit" className="btn-primary" disabled={saving}>
                {saving ? 'Đang lưu...' : 'Lưu hồ sơ'}
              </button>
            </div>
          </form>
        )}
      </section>

      <section className="profile-card">
        <h2>Lời mời &amp; Đơn ứng tuyển của tôi</h2>
        {appError && <div className="error-banner">{appError}</div>}

        {loadingApps ? (
          <p className="muted-text">Đang tải danh sách lời mời và đơn ứng tuyển...</p>
        ) : (
          <>
            <div className="applications-section" style={{ marginTop: '0.75rem' }}>
              <h3>
                Lời mời tham gia dự án (
                {myApplications.filter((a) => a.type === 'invite').length})
              </h3>
              {myApplications.filter((a) => a.type === 'invite').length === 0 ? (
                <p className="muted-text">Bạn chưa nhận được lời mời nào.</p>
              ) : (
                <div className="applications-list">
                  {myApplications
                    .filter((a) => a.type === 'invite')
                    .map((invite) => (
                      <div key={invite.id} className="application-item">
                        <div className="application-item-info">
                          <div className="application-item-header">
                            <strong>
                              <Link to={`/projects/${invite.project_id}`}>
                                {invite.project_title}
                              </Link>
                            </strong>
                            <span className="profile-email-badge">{invite.role_name}</span>
                            <span className="inline-meta">Chủ dự án: {invite.owner_name}</span>
                          </div>
                          {invite.ai_reason && (
                            <p className="application-message">
                              <strong>Lý do gợi ý:</strong> {invite.ai_reason}
                            </p>
                          )}
                          {invite.message && (
                            <p className="application-message">“{invite.message}”</p>
                          )}
                        </div>
                        <div className="application-item-actions">
                          {invite.status === 'pending' ? (
                            <>
                              <button
                                type="button"
                                className="btn-primary"
                                disabled={respondingId === invite.id}
                                onClick={() => handleRespondInvite(invite.id, 'accepted')}
                              >
                                {respondingId === invite.id ? 'Đang xử lý...' : 'Chấp nhận'}
                              </button>
                              <button
                                type="button"
                                className="btn-secondary"
                                disabled={respondingId === invite.id}
                                onClick={() => handleRespondInvite(invite.id, 'rejected')}
                              >
                                Từ chối
                              </button>
                            </>
                          ) : (
                            <span
                              className={`status-badge ${
                                invite.status === 'accepted' ? 'status-open' : 'status-rejected'
                              }`}
                            >
                              {invite.status === 'accepted' ? 'Đã chấp nhận' : 'Đã từ chối'}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>

            <div className="applications-section" style={{ marginTop: '1.25rem' }}>
              <h3>
                Đơn đã ứng tuyển ({myApplications.filter((a) => a.type === 'apply').length})
              </h3>
              {myApplications.filter((a) => a.type === 'apply').length === 0 ? (
                <p className="muted-text">Bạn chưa gửi đơn ứng tuyển nào.</p>
              ) : (
                <div className="applications-list">
                  {myApplications
                    .filter((a) => a.type === 'apply')
                    .map((app) => (
                      <div key={app.id} className="application-item">
                        <div className="application-item-info">
                          <div className="application-item-header">
                            <strong>
                              <Link to={`/projects/${app.project_id}`}>
                                {app.project_title}
                              </Link>
                            </strong>
                            <span className="profile-email-badge">{app.role_name}</span>
                            <span className="inline-meta">Chủ dự án: {app.owner_name}</span>
                          </div>
                          {app.message && (
                            <p className="application-message">“{app.message}”</p>
                          )}
                        </div>
                        <div className="application-item-actions">
                          <span
                            className={`status-badge ${
                              app.status === 'accepted'
                                ? 'status-open'
                                : app.status === 'pending'
                                  ? 'status-pending'
                                  : 'status-rejected'
                            }`}
                          >
                            {app.status === 'pending'
                              ? 'Đang chờ duyệt'
                              : app.status === 'accepted'
                                ? 'Đã được chấp nhận'
                                : 'Đã bị từ chối'}
                          </span>
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
