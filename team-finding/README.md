# Team Finding

Nền tảng tìm đồng đội làm dự án dành cho sinh viên (**React + Node.js + PostgreSQL**), hỗ trợ luồng kết nối 2 chiều (`Đăng dự án → Ứng tuyển / Mời từ AI gợi ý → Duyệt thành viên → Quản lý nhóm`).

## Cấu trúc thư mục

```text
team-finding/
├── frontend/          # React 19 + Vite + React Router
├── backend/           # Node.js + Express + pg + JWT + AI Recommender
├── database/          # PostgreSQL schema (schema.sql)
├── docs/              # Implementation plans
└── README.md
```

## Biến môi trường (`backend/.env`)

Sao chép `backend/.env.example` thành `backend/.env` và cấu hình:

```env
PORT=5000
DATABASE_URL=postgresql://postgres:<password>@<host>:5432/postgres
JWT_SECRET=team-finding-dev-secret-change-me
GEMINI_API_KEY=
GEMINI_MODEL=gemini-2.5-flash
```

- `GEMINI_API_KEY` được giữ hoàn toàn ở tầng máy chủ (`backend/`). Nếu để trống hoặc gặp lỗi mạng, hệ thống tự động dùng chế độ **Rule-based Fallback** để vẫn trả về gợi ý và lý do.

## Cài đặt & Chạy

### 1. Backend & Database
```bash
cd team-finding/backend
npm install
npm run migrate
npm test
npm run dev
```

### 2. Frontend
```bash
cd team-finding/frontend
npm install
npm run dev
npm run build
```

Mặc định Frontend chạy tại `http://localhost:5173` (proxy `/api` tới `http://localhost:5000`).
