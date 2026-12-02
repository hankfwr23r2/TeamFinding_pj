# Team Finding

Project fullstack sử dụng **React**, **Node.js (Express)** và **PostgreSQL**.

## Cấu trúc thư mục

```text
team-finding/
├── frontend/          # React + Vite
├── backend/           # Node.js + Express + pg (PostgreSQL)
├── database/          # SQL schemas / migrations
└── README.md
```

## Bắt đầu nhanh

### 1. Database (PostgreSQL)
Tạo database `team_finding` trong PostgreSQL, sau đó cấu hình chuỗi kết nối ở `backend/.env` (tham khảo `backend/.env.example`).

### 2. Backend
```bash
cd backend
cp .env.example .env
npm install
npm run dev
```

### 3. Frontend
```bash
cd frontend
npm install
npm run dev
```
