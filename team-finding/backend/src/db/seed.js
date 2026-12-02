import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { pool } from './index.js';

async function seed() {
  const passwordHash = await bcrypt.hash('123456', 10);

  const usersData = [
    {
      name: 'Nguyễn Văn An',
      email: 'an@student.edu.vn',
      major: 'Kỹ thuật phần mềm',
      academic_year: 'Năm 3',
      bio: 'Thích xây dựng sản phẩm MVP và tham gia hackathon.',
      skills: ['Product Management', 'Figma', 'React'],
      goals: ['Khởi nghiệp / MVP', 'Hackathon / Cuộc thi'],
      hours_per_week: 15,
      availability_slots: ['mon_evening', 'wed_evening', 'sat_morning'],
    },
    {
      name: 'Trần Thị Bình',
      email: 'binh@student.edu.vn',
      major: 'Khoa học máy tính',
      academic_year: 'Năm 3',
      bio: 'Chuyên Frontend React/TypeScript và thiết kế giao diện.',
      skills: ['React', 'TypeScript', 'Tailwind CSS', 'Figma'],
      goals: ['Hackathon / Cuộc thi', 'Học hỏi & Portfolio'],
      hours_per_week: 12,
      availability_slots: ['mon_evening', 'wed_evening', 'sat_morning'],
    },
    {
      name: 'Lê Minh Cường',
      email: 'cuong@student.edu.vn',
      major: 'Hệ thống thông tin',
      academic_year: 'Năm 4',
      bio: 'Backend Node.js, PostgreSQL và tối ưu truy vấn dữ liệu.',
      skills: ['Node.js', 'PostgreSQL', 'Express', 'Python'],
      goals: ['Khởi nghiệp / MVP', 'Đồ án môn học'],
      hours_per_week: 18,
      availability_slots: ['tue_evening', 'thu_evening', 'sat_afternoon', 'sun_morning'],
    },
  ];

  const userIds = {};

  for (const u of usersData) {
    const existing = await pool.query('SELECT id FROM users WHERE email = $1', [u.email]);
    if (existing.rows.length > 0) {
      userIds[u.email] = existing.rows[0].id;
    } else {
      const inserted = await pool.query(
        `INSERT INTO users (name, email, password_hash, major, academic_year, bio, skills, goals, hours_per_week, availability_slots)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING id`,
        [u.name, u.email, passwordHash, u.major, u.academic_year, u.bio, u.skills, u.goals, u.hours_per_week, u.availability_slots],
      );
      userIds[u.email] = inserted.rows[0].id;
    }
  }

  const projectsData = [
    {
      owner_id: userIds['an@student.edu.vn'],
      title: 'Ứng dụng ghép nhóm học tập thông minh',
      description: 'Xây dựng web app giúp sinh viên tìm bạn cùng học và làm đồ án theo kỹ năng và lịch rảnh.',
      goal: 'Khởi nghiệp / MVP',
      weekly_hours_required: 12,
      roles: [
        { role_name: 'Frontend Developer', required_skills: ['React', 'TypeScript'], slots_needed: 1 },
        { role_name: 'Backend Developer', required_skills: ['Node.js', 'PostgreSQL'], slots_needed: 1 },
      ],
    },
    {
      owner_id: userIds['binh@student.edu.vn'],
      title: 'Trợ lý ôn thi AI cho sinh viên',
      description: 'Nền tảng tạo flashcard và câu hỏi trắc nghiệm từ slide bài giảng.',
      goal: 'Hackathon / Cuộc thi',
      weekly_hours_required: 10,
      roles: [
        { role_name: 'Backend / AI Engineer', required_skills: ['Node.js', 'Python', 'PostgreSQL'], slots_needed: 1 },
      ],
    },
  ];

  for (const p of projectsData) {
    const existingProj = await pool.query('SELECT id FROM projects WHERE owner_id = $1 AND title = $2', [p.owner_id, p.title]);
    if (existingProj.rows.length === 0) {
      const projRes = await pool.query(
        `INSERT INTO projects (owner_id, title, description, goal, weekly_hours_required, status)
         VALUES ($1, $2, $3, $4, $5, 'open')
         RETURNING id`,
        [p.owner_id, p.title, p.description, p.goal, p.weekly_hours_required],
      );
      const projectId = projRes.rows[0].id;
      for (const r of p.roles) {
        await pool.query(
          `INSERT INTO project_roles (project_id, role_name, required_skills, slots_needed)
           VALUES ($1, $2, $3, $4)`,
          [projectId, r.role_name, r.required_skills, r.slots_needed],
        );
      }
    }
  }

  console.log('Seeded sample users and projects successfully.');
}

seed()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
