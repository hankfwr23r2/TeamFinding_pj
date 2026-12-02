# Team Finding MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Xây dựng hoàn chỉnh MVP **Nền tảng tìm đồng đội làm dự án (`team-finding`)** cho sinh viên với luồng kết nối 2 chiều (`Đăng dự án → Ứng tuyển / Mời từ AI gợi ý → Duyệt thành viên → Quản lý nhóm`), xác thực JWT thật và lưu trữ hoàn toàn trên PostgreSQL.

**Architecture:** Kiến trúc 3 tầng tách biệt trong `team-finding/`: `frontend/` (React + Vite + React Router), `backend/` (Node.js + Express REST API + JWT auth + tầng dịch vụ AI giữ API key tại server), và `database/` (PostgreSQL với schema quan hệ chuẩn hóa). Tính năng AI gợi ý sử dụng mô hình Hybrid (lọc & chấm điểm sơ bộ trên dữ liệu thật → tinh chỉnh xếp hạng & sinh lý do bằng Gemini API tại server → fallback rule-based khi thiếu key hoặc lỗi mạng).

**Tech Stack:** React 19, Vite 6, React Router, Node.js 24, Express 4, PostgreSQL (`pg`), `bcryptjs`, `jsonwebtoken`, `@google/genai` (hoặc `fetch` tới Gemini REST API), `vitest` / `node:test` + `supertest`.

**Spec:** Đã thống nhất qua phiên brainstorming (2026-12-02): Kết nối 2 chiều (Apply + Invite), Auth thật (Email/Password + JWT), AI Hybrid + Fallback (Gemini API mặc định ở server).

---

## Global Constraints

- **Persistence thật 100%:** Nghiêm cấm dùng `localStorage`, `sessionStorage`, hoặc dữ liệu mock tĩnh để thay thế cho PostgreSQL persistence. Mọi trạng thái nghiệp vụ (user, profile, project, role, application, invite, member) phải đọc/ghi qua API và lưu trong PostgreSQL (`localStorage` chỉ được phép lưu JWT token phiên đăng nhập nếu cần).
- **Bảo mật API Key AI:** API key của mô hình AI (`GEMINI_API_KEY`) chỉ được cấu hình trong `backend/.env` và gọi từ `backend/`, tuyệt đối không lộ ra `frontend/`.
- **Phân quyền chặt chẽ:** Mọi endpoint ghi/duyệt/mời/xem gợi ý phải kiểm tra JWT và quyền sở hữu (`owner_id` đối với chủ dự án, `user_id` đối với người nhận lời mời).
- **Tính toàn vẹn dữ liệu:** Thao tác duyệt đơn (`accepted`) hoặc chấp nhận lời mời (`accepted`) phải chạy trong PostgreSQL transaction (`BEGIN ... COMMIT`) để cập nhật đồng thời `applications.status`, `project_members`, và `project_roles.slots_filled`, không cho phép vượt quá `slots_needed`.

---

## External Service Permissions & Credentials Needed

Các thành phần sau yêu cầu quyền truy cập / thông tin xác thực từ môi trường bên ngoài trước khi chạy thực tế hoặc nghiệm thu E2E:

1. **PostgreSQL Server (Local hoặc Cloud như Neon/Supabase/Docker):**
   - Cần quyền tạo database `team_finding`, tạo bảng, và chuỗi kết nối `DATABASE_URL` trong `backend/.env`.
2. **Google Gemini API (`GEMINI_API_KEY`):**
   - Cần API key hợp lệ đặt trong `backend/.env` để kiểm thử nhánh gọi LLM thật (nếu chưa có key, hệ thống vẫn chạy qua nhánh Fallback nhưng cần key để nghiệm thu phần AI LLM thật).
3. **Mạng Internet từ Backend (khi chạy AI thật):**
   - Máy chủ Node.js cần quyền outbound HTTPS tới `generativelanguage.googleapis.com`.

---

## Settled Decisions (Đã chốt từ Review)

1. **Môi trường chạy PostgreSQL:** Không dùng Docker; kết nối trực tiếp tới PostgreSQL qua `DATABASE_URL` trong `backend/.env` (local PostgreSQL hoặc cloud như Neon/Supabase).
2. **Model Gemini mặc định:** `gemini-2.5-flash`.
3. **Định dạng `availability_slots`:** Mảng các slot cố định (ví dụ: `["mon_evening", "wed_evening", "sat_morning"]`) kết hợp `hours_per_week` để SQL & AI chấm điểm chính xác.
4. **Quy định mật khẩu & Email:** Email hợp lệ chuẩn và mật khẩu tối thiểu 6 ký tự (không ràng buộc thêm email trường).

---

## Review Focus

1. **Duyệt trùng hoặc vượt quá `slots_needed` (Race condition):** Hai đơn cùng được chủ dự án bấm duyệt gần như đồng thời cho một vai trò chỉ còn 1 slot trống → Transaction + `SELECT ... FOR UPDATE` phải chặn đơn thứ 2 và trả về `409 Conflict`.
2. **Ứng tuyển / Mời trùng lặp hoặc tự ứng tuyển dự án của mình:** Chủ dự án tự ứng tuyển/mời chính mình, hoặc sinh viên nộp 2 đơn `pending` vào cùng 1 vai trò → API phải từ chối với `400`/`409`.
3. **Chủ dự án trái phép xem AI gợi ý hoặc duyệt đơn:** User B (không phải `owner_id`) gọi API gợi ý hoặc duyệt đơn của dự án User A → API phải trả `403 Forbidden`.
4. **Lỗi hoặc thiếu `GEMINI_API_KEY`:** Khi `GEMINI_API_KEY` trống, sai, hoặc timeout → Backend không được crash `500`, phải trả `200` với kết quả Fallback kèm cờ `source: "fallback"` và lý do sinh tự động.
5. **Mất đồng bộ UI khi đổi trạng thái:** Sau khi duyệt đơn hoặc chấp nhận lời mời, số `slots_filled` và danh sách thành viên trên UI phải cập nhật từ response/re-fetch API thật, không dựa vào state giả định nếu API thất bại.

---

## Acceptance Criteria (AC) Matrix

| AC ID | Mô tả tiêu chí nghiệm thu | Task phụ trách |
| :--- | :--- | :--- |
| **AC-01** | Database PostgreSQL khởi tạo đủ 5 bảng, ràng buộc khóa ngoại/unique đầy đủ, API `/api/health` kết nối DB thành công. | Task 1 |
| **AC-02** | Người dùng đăng ký, đăng nhập thật bằng email/mật khẩu, nhận JWT, và lấy thông tin `/api/auth/me` thành công; sai thông tin trả `401`. | Task 2 |
| **AC-03** | Sinh viên xem và cập nhật hồ sơ cá nhân (`skills`, `goals`, `hours_per_week`, `availability_slots`) lưu trực tiếp xuống PostgreSQL và hiển thị lại sau reload. | Task 3 |
| **AC-04** | Chủ dự án tạo dự án kèm vai trò cần tuyển; mọi người xem/lọc danh sách dự án đang mở và xem chi tiết vai trò còn thiếu từ PostgreSQL. | Task 4 |
| **AC-05** | Sinh viên ứng tuyển vào vai trò còn thiếu; chủ dự án duyệt (`accepted`/`rejected`) trong transaction, tự động thêm `project_members` và tăng `slots_filled`. | Task 5 |
| **AC-06** | Chủ dự án gọi AI gợi ý thành viên cho từng vai trò (nhận điểm + lý do từ Gemini hoặc Fallback), gửi lời mời (`invite`), và sinh viên nhận/từ chối lời mời. | Task 6 |
| **AC-07** | Toàn bộ luồng E2E `Đăng ký → Hồ sơ → Đăng dự án → Ứng tuyển / Mời AI → Duyệt → Quản lý nhóm` chạy thông suốt trên UI + PostgreSQL thật. | Task 7 |

---

## File Structure Overview

- `team-finding/database/schema.sql` — DDL PostgreSQL (`users`, `projects`, `project_roles`, `applications`, `project_members`)
- `team-finding/backend/src/db/migrate.js` — Script chạy schema SQL idempotent
- `team-finding/backend/src/middleware/auth.js` — Middleware xác thực JWT
- `team-finding/backend/src/routes/auth.js` — `/api/auth/register`, `/api/auth/login`, `/api/auth/me`
- `team-finding/backend/src/routes/profiles.js` — `/api/profiles/me`, `/api/profiles/:id`
- `team-finding/backend/src/routes/projects.js` — CRUD dự án, vai trò, danh sách thành viên
- `team-finding/backend/src/routes/applications.js` — Ứng tuyển, mời tham gia, duyệt/phản hồi
- `team-finding/backend/src/services/aiRecommender.js` — Hybrid scoring + Gemini API + Fallback
- `team-finding/backend/src/routes/recommendations.js` — `/api/projects/:id/roles/:roleId/recommendations`
- `team-finding/backend/tests/*.test.js` — Integration tests chạy với PostgreSQL test DB
- `team-finding/frontend/src/api/client.js` — HTTP client gắn JWT, xử lý lỗi thống nhất
- `team-finding/frontend/src/context/AuthContext.jsx` — Quản lý phiên đăng nhập qua `/api/auth/me`
- `team-finding/frontend/src/pages/` — `LoginPage.jsx`, `RegisterPage.jsx`, `ExploreProjectsPage.jsx`, `ProjectDetailPage.jsx`, `MyProjectsPage.jsx`, `ProfileInvitesPage.jsx`

---

## Tasks

### Task 1: Thiết kế & Khởi tạo PostgreSQL Schema + Migration + Health Check
- **Mục tiêu:** Tạo schema quan hệ đầy đủ cho 5 bảng cốt lõi trên PostgreSQL và script khởi tạo idempotent, đảm bảo `/api/health` xác nhận kết nối DB thật.
- **AC ID:** AC-01
- **Input / Output:**
  - *Input:* Kết nối `DATABASE_URL` trong `backend/.env`.
  - *Output:* 5 bảng (`users`, `projects`, `project_roles`, `applications`, `project_members`) với constraints (`UNIQUE`, `CHECK`, `FOREIGN KEY`) được tạo trong PostgreSQL; `GET /api/health` trả `{ status: 'ok', db: 'connected' }`.
- **File dự kiến:**
  - Modify: `team-finding/database/schema.sql`
  - Create: `team-finding/backend/src/db/migrate.js`
  - Modify: `team-finding/backend/package.json` (thêm script `migrate`, `test`)
  - Test: `team-finding/backend/tests/health.test.js`
- **Phụ thuộc:** PostgreSQL Server đang chạy và `DATABASE_URL` hợp lệ.
- **Steps:**
  - [ ] **Step 1:** Viết failing test `health.test.js` kiểm tra `GET /api/health` trả `200` và kiểm tra sự tồn tại của 5 bảng trong `information_schema.tables`.
  - [ ] **Step 2:** Chạy `node --test tests/health.test.js` → xác nhận FAIL do chưa có bảng.
  - [ ] **Step 3:** Hoàn thiện `database/schema.sql` (dùng `CREATE TABLE IF NOT EXISTS`, constraint `slots_filled <= slots_needed`, unique `(project_id, user_id)` trên `project_members`) và `src/db/migrate.js`.
  - [ ] **Step 4:** Chạy `npm run migrate` và chạy lại `node --test tests/health.test.js` → xác nhận PASS.
- **Cách kiểm tra:** Chạy `npm run migrate` 2 lần liên tiếp (kiểm tra idempotent) và chạy `node --test tests/health.test.js`.
- **Bằng chứng:** Output terminal của `npm run migrate` thoát với mã `0` và output `health.test.js` PASS toàn bộ assertions.
- **Điều kiện chuyển nghiệm thu:** Cả 5 bảng tồn tại trong PostgreSQL với đầy đủ ràng buộc và `/api/health` trả `200`.

---

### Task 2: Xác thực người dùng thật (Register, Login, JWT Middleware) — Backend & Frontend
- **Mục tiêu:** Xây dựng luồng đăng ký, đăng nhập, mã hóa mật khẩu (`bcryptjs`), cấp/kiểm tra JWT ở backend và trang Đăng ký/Đăng nhập + `AuthContext` ở frontend.
- **AC ID:** AC-02
- **Input / Output:**
  - *Input:* `{ name, email, password }` (Register), `{ email, password }` (Login), `Authorization: Bearer <token>` (`/api/auth/me`).
  - *Output:* JWT token + thông tin user (không trả `password_hash`); UI chuyển hướng vào app sau khi đăng nhập thành công.
- **File dự kiến:**
  - Create: `team-finding/backend/src/middleware/auth.js` (`requireAuth`)
  - Create: `team-finding/backend/src/routes/auth.js`
  - Modify: `team-finding/backend/src/index.js` (mount `/api/auth`)
  - Test: `team-finding/backend/tests/auth.test.js`
  - Create: `team-finding/frontend/src/api/client.js`
  - Create: `team-finding/frontend/src/context/AuthContext.jsx`
  - Create: `team-finding/frontend/src/pages/LoginPage.jsx`, `RegisterPage.jsx`
  - Modify: `team-finding/frontend/src/App.jsx`
- **Phụ thuộc:** Task 1 (bảng `users`).
- **Steps:**
  - [ ] **Step 1:** Viết failing tests `auth.test.js` cho: đăng ký thành công (`201`), trùng email (`409`), đăng nhập đúng (`200` + JWT), đăng nhập sai (`401`), `/api/auth/me` có/không có token (`200`/`401`).
  - [ ] **Step 2:** Chạy `node --test tests/auth.test.js` → xác nhận FAIL.
  - [ ] **Step 3:** Implement `middleware/auth.js` (`requireAuth`), `routes/auth.js` (hash password bằng `bcryptjs`, ký JWT bằng `JWT_SECRET`), và mount vào `src/index.js`.
  - [ ] **Step 4:** Chạy `node --test tests/auth.test.js` → xác nhận PASS.
  - [ ] **Step 5:** Implement `api/client.js`, `AuthContext.jsx`, `LoginPage.jsx`, `RegisterPage.jsx` và routing bảo vệ trang riêng tư trong `App.jsx`.
- **Cách kiểm tra:** Chạy `auth.test.js` và build frontend (`npm run build`), kiểm tra đăng ký + đăng nhập trên trình duyệt gọi API thật.
- **Bằng chứng:** Log `auth.test.js` PASS; Network tab cho thấy `/api/auth/register`, `/api/auth/login`, `/api/auth/me` trả `200`/`201` từ PostgreSQL.
- **Điều kiện chuyển nghiệm thu:** Mọi test auth PASS, không lưu user object giả vào `localStorage`, sai mật khẩu hoặc thiếu token luôn bị chặn.

---

### Task 3: Hồ sơ kỹ năng, mục tiêu & thời gian rảnh — Backend & Frontend
- **Mục tiêu:** Cho phép sinh viên xem và cập nhật hồ sơ cá nhân (`major`, `academic_year`, `bio`, `skills[]`, `goals[]`, `hours_per_week`, `availability_slots[]`) lưu thật trong PostgreSQL.
- **AC ID:** AC-03
- **Input / Output:**
  - *Input:* Payload cập nhật hồ sơ qua `PUT /api/profiles/me` (yêu cầu JWT).
  - *Output:* Bản ghi hồ sơ mới nhất từ PostgreSQL; UI hiển thị và giữ nguyên dữ liệu sau khi F5 reload.
- **File dự kiến:**
  - Create: `team-finding/backend/src/routes/profiles.js`
  - Modify: `team-finding/backend/src/index.js` (mount `/api/profiles`)
  - Test: `team-finding/backend/tests/profiles.test.js`
  - Create: `team-finding/frontend/src/pages/ProfileInvitesPage.jsx` (phần Profile form)
- **Phụ thuộc:** Task 2 (`requireAuth`).
- **Steps:**
  - [ ] **Step 1:** Viết failing tests `profiles.test.js`: đọc `/api/profiles/me`, cập nhật `skills`, `goals`, `hours_per_week`, `availability_slots`, validate `hours_per_week` âm trả `400`.
  - [ ] **Step 2:** Chạy `node --test tests/profiles.test.js` → xác nhận FAIL.
  - [ ] **Step 3:** Implement `routes/profiles.js` (`GET /me`, `PUT /me`, `GET /:id`).
  - [ ] **Step 4:** Chạy `node --test tests/profiles.test.js` → xác nhận PASS.
  - [ ] **Step 5:** Implement form chỉnh sửa hồ sơ (nhập tag kỹ năng, chọn mục tiêu, chọn khung giờ rảnh & số giờ/tuần) trong `ProfileInvitesPage.jsx` kết nối `GET/PUT /api/profiles/me`.
- **Cách kiểm tra:** Chạy `profiles.test.js` và test thủ công cập nhật hồ sơ trên UI rồi F5 reload trang.
- **Bằng chứng:** Log `profiles.test.js` PASS; sau F5 dữ liệu trên UI khớp 100% với bản ghi trong bảng `users` PostgreSQL.
- **Điều kiện chuyển nghiệm thu:** Cập nhật và đọc lại hồ sơ hoạt động ổn định, validation đầu vào đầy đủ.

---

### Task 4: Đăng dự án, vai trò cần tuyển & Khám phá dự án — Backend & Frontend
- **Mục tiêu:** Cho phép chủ dự án tạo dự án kèm danh sách vai trò cần tuyển (`project_roles`) và sinh viên tìm kiếm/lọc các dự án đang mở.
- **AC ID:** AC-04
- **Input / Output:**
  - *Input:* `{ title, description, goal, weekly_hours_required, roles: [{ role_name, required_skills, slots_needed }] }`, query lọc `?skill=...&goal=...`.
  - *Output:* Dự án & các vai trò được lưu trong transaction vào `projects` + `project_roles`; danh sách & trang chi tiết hiển thị số slot còn trống (`slots_needed - slots_filled`).
- **File dự kiến:**
  - Create: `team-finding/backend/src/routes/projects.js`
  - Modify: `team-finding/backend/src/index.js` (mount `/api/projects`)
  - Test: `team-finding/backend/tests/projects.test.js`
  - Create: `team-finding/frontend/src/pages/ExploreProjectsPage.jsx`
  - Create: `team-finding/frontend/src/pages/ProjectDetailPage.jsx`
  - Create: `team-finding/frontend/src/pages/MyProjectsPage.jsx` (form tạo dự án + danh sách dự án của tôi)
- **Phụ thuộc:** Task 2 (`requireAuth`), Task 1 (bảng `projects`, `project_roles`).
- **Steps:**
  - [ ] **Step 1:** Viết failing tests `projects.test.js`: tạo dự án kèm >=1 vai trò (`201`), tạo dự án rỗng vai trò (`400`), lọc dự án theo kỹ năng/mục tiêu (`200`), lấy chi tiết dự án kèm danh sách vai trò & thành viên (`200`).
  - [ ] **Step 2:** Chạy `node --test tests/projects.test.js` → xác nhận FAIL.
  - [ ] **Step 3:** Implement `routes/projects.js` (`POST /`, `GET /`, `GET /mine`, `GET /:id`, `PATCH /:id/status`).
  - [ ] **Step 4:** Chạy `node --test tests/projects.test.js` → xác nhận PASS.
  - [ ] **Step 5:** Implement `ExploreProjectsPage.jsx`, `ProjectDetailPage.jsx`, và phần tạo/danh sách dự án trong `MyProjectsPage.jsx`.
- **Cách kiểm tra:** Chạy `projects.test.js`; tạo dự án trên UI và kiểm tra dự án xuất hiện ở trang Khám phá + lọc theo kỹ năng.
- **Bằng chứng:** Log `projects.test.js` PASS; dự án mới tạo hiển thị đúng vai trò & số slot trên UI sau khi reload.
- **Điều kiện chuyển nghiệm thu:** Tạo dự án transaction thành công, lọc/xem chi tiết chính xác từ PostgreSQL.

---

### Task 5: Luồng Ứng tuyển, Duyệt đơn & Quản lý nhóm — Backend & Frontend
- **Mục tiêu:** Hoàn thiện luồng lõi `Ứng tuyển → Duyệt thành viên → Thêm vào nhóm` với transaction an toàn, chặn ứng tuyển trùng, tự ứng tuyển, và vượt quá `slots_needed`.
- **AC ID:** AC-05
- **Input / Output:**
  - *Input:* `POST /api/projects/:id/roles/:roleId/apply` (`{ message }`), `PATCH /api/applications/:appId/review` (`{ status: 'accepted' | 'rejected' }`).
  - *Output:* Khi `accepted`, `applications.status = 'accepted'`, tạo bản ghi `project_members`, tăng `project_roles.slots_filled` lên 1.
- **File dự kiến:**
  - Create: `team-finding/backend/src/routes/applications.js`
  - Modify: `team-finding/backend/src/index.js` (mount `/api/applications` và route lồng dưới `/api/projects`)
  - Test: `team-finding/backend/tests/applications.test.js`
  - Modify: `team-finding/frontend/src/pages/ProjectDetailPage.jsx` (nút Ứng tuyển + trạng thái đã nộp)
  - Modify: `team-finding/frontend/src/pages/MyProjectsPage.jsx` (danh sách đơn ứng tuyển, nút Duyệt/Từ chối, danh sách thành viên nhóm)
- **Phụ thuộc:** Task 4 (`projects`, `project_roles`).
- **Steps:**
  - [ ] **Step 1:** Viết failing tests `applications.test.js`: ứng tuyển hợp lệ (`201`), tự ứng tuyển dự án mình (`400`), ứng tuyển trùng (`409`), người không phải owner duyệt đơn (`403`), duyệt thành công tăng `slots_filled` & tạo `project_members` (`200`), duyệt khi role đã đầy (`409`).
  - [ ] **Step 2:** Chạy `node --test tests/applications.test.js` → xác nhận FAIL.
  - [ ] **Step 3:** Implement `routes/applications.js` với PostgreSQL transaction (`BEGIN`, `SELECT ... FOR UPDATE` trên `project_roles`, `COMMIT`/`ROLLBACK`).
  - [ ] **Step 4:** Chạy `node --test tests/applications.test.js` → xác nhận PASS.
  - [ ] **Step 5:** Cập nhật UI `ProjectDetailPage.jsx` và `MyProjectsPage.jsx` để nộp đơn, duyệt/từ chối và xem thành viên nhóm.
- **Cách kiểm tra:** Chạy `applications.test.js` (bao gồm case slot đầy & phân quyền); test trên UI với 2 tài khoản khác nhau.
- **Bằng chứng:** Log `applications.test.js` PASS; sau khi duyệt trên UI, `slots_filled` tăng và ứng viên xuất hiện trong danh sách thành viên nhóm.
- **Điều kiện chuyển nghiệm thu:** Transaction đảm bảo không vượt slot, phân quyền chặt chẽ, UI đồng bộ với PostgreSQL.

---

### Task 6: AI Gợi ý thành viên (Hybrid + Gemini + Fallback) & Luồng Mời tham gia 2 chiều
- **Mục tiêu:** Xây dựng dịch vụ AI ở server để gợi ý ứng viên theo kỹ năng, mục tiêu, thời gian rảnh kèm lý do gợi ý; cho phép chủ dự án gửi lời mời (`invite`) và sinh viên phản hồi (`accepted`/`rejected`).
- **AC ID:** AC-06
- **Input / Output:**
  - *Input:* `GET /api/projects/:id/roles/:roleId/recommendations` (chỉ `owner_id`), `POST /api/projects/:id/roles/:roleId/invite` (`{ userId, aiReason }`), `PATCH /api/applications/:appId/respond` (`{ status }`).
  - *Output:* Danh sách top ứng viên kèm `score`, `reason`, `source: 'gemini' | 'fallback'`; lời mời được lưu vào `applications` (`type = 'invite'`) và khi sinh viên chấp nhận sẽ vào `project_members`.
- **File dự kiến:**
  - Create: `team-finding/backend/src/services/aiRecommender.js` (`scoreCandidates`, `recommendWithGemini`, `getRecommendationsForRole`)
  - Create: `team-finding/backend/src/routes/recommendations.js`
  - Modify: `team-finding/backend/src/routes/applications.js` (thêm endpoint `invite`, `GET /api/applications/me`, `PATCH /:appId/respond`)
  - Modify: `team-finding/backend/src/index.js`
  - Modify: `team-finding/backend/.env.example` (thêm `GEMINI_API_KEY`, `GEMINI_MODEL`, `JWT_SECRET`)
  - Test: `team-finding/backend/tests/recommendations.test.js`
  - Modify: `team-finding/frontend/src/pages/MyProjectsPage.jsx` (panel AI Gợi ý theo từng vai trò + nút Mời tham gia)
  - Modify: `team-finding/frontend/src/pages/ProfileInvitesPage.jsx` (tab/danh sách Lời mời & Đơn đã nộp)
- **Phụ thuộc:** Task 3 (hồ sơ sinh viên), Task 5 (bảng `applications`, `project_members`).
- **Steps:**
  - [ ] **Step 1:** Viết failing tests `recommendations.test.js`: chặn non-owner gọi gợi ý (`403`), loại trừ thành viên đã ở trong nhóm, trả về top ứng viên + `reason` ở chế độ Fallback khi không có `GEMINI_API_KEY`, mock Gemini response trả `source: 'gemini'`, gửi invite (`201`), sinh viên chấp nhận invite tạo `project_members` (`200`).
  - [ ] **Step 2:** Chạy `node --test tests/recommendations.test.js` → xác nhận FAIL.
  - [ ] **Step 3:** Implement `aiRecommender.js` (chấm điểm kỹ năng + mục tiêu + thời gian rảnh; gọi Gemini REST API từ server; fallback an toàn khi thiếu key/lỗi/timeout) và routes tương ứng.
  - [ ] **Step 4:** Chạy `node --test tests/recommendations.test.js` → xác nhận PASS.
  - [ ] **Step 5:** Tích hợp UI panel "AI Gợi ý thành viên" ở `MyProjectsPage.jsx` và danh sách "Lời mời của tôi" ở `ProfileInvitesPage.jsx`.
- **Cách kiểm tra:** Chạy `recommendations.test.js`; test trên UI ở cả trạng thái có `GEMINI_API_KEY` (nếu có) và không có key (fallback).
- **Bằng chứng:** Log `recommendations.test.js` PASS; UI hiển thị lý do gợi ý rõ ràng, gửi lời mời và chấp nhận lời mời cập nhật thành viên nhóm thật trong PostgreSQL.
- **Điều kiện chuyển nghiệm thu:** API key chỉ nằm ở server, fallback không crash, luồng 2 chiều hoàn chỉnh.

---

### Task 7: Kiểm thử tích hợp E2E toàn hệ thống & Tài liệu vận hành
- **Mục tiêu:** Chạy toàn bộ bộ test backend, build production frontend, kiểm tra kịch bản E2E đầy đủ trên trình duyệt kết nối PostgreSQL thật và cập nhật tài liệu hướng dẫn chạy/kiểm thử.
- **AC ID:** AC-07
- **Input / Output:**
  - *Input:* Toàn bộ codebase `frontend/` + `backend/` + `database/` + PostgreSQL thật.
  - *Output:* Toàn bộ test suite PASS, `npm run build` frontend thành công không lỗi, kịch bản E2E từ đăng ký → hồ sơ → đăng dự án → ứng tuyển / mời AI → duyệt → quản lý nhóm đạt 100%.
- **File dự kiến:**
  - Create: `team-finding/backend/tests/e2e-flow.test.js`
  - Modify: `team-finding/README.md` (cập nhật hướng dẫn biến môi trường, migrate, chạy test)
- **Phụ thuộc:** Task 1 → Task 6.
- **Steps:**
  - [ ] **Step 1:** Viết `e2e-flow.test.js` mô phỏng trọn vẹn kịch bản: User A & B đăng ký → cập nhật hồ sơ → User A tạo dự án (2 vai trò) → User B ứng tuyển vai trò 1 → User A duyệt User B → User A gọi AI gợi ý cho vai trò 2 → User A mời User C → User C chấp nhận → kiểm tra danh sách `project_members` và `slots_filled`.
  - [ ] **Step 2:** Chạy toàn bộ backend test suite (`npm test`) và frontend build (`npm run build`).
  - [ ] **Step 3:** Chạy server + frontend thật, kiểm tra thủ công toàn bộ luồng trên trình duyệt, xác nhận F5 không mất dữ liệu.
  - [ ] **Step 4:** Cập nhật `team-finding/README.md` với lệnh chạy migrate, dev, test và danh sách biến môi trường.
- **Cách kiểm tra:** `cd team-finding/backend && npm test` và `cd team-finding/frontend && npm run build`.
- **Bằng chứng:** Kết quả `npm test` 100% PASS (0 fail, 0 skipped), `npm run build` exit code 0, xác nhận dữ liệu persistence trong PostgreSQL sau khi reload trình duyệt.
- **Điều kiện chuyển nghiệm thu:** Đạt toàn bộ `AC-01` đến `AC-07`, không vi phạm Global Constraints.
