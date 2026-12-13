# LensLearn Web

Giao diện **Next.js + React + TypeScript + Tailwind CSS** cho hệ thống LensLearn.
Dùng chung FastAPI, PostgreSQL và tài khoản với ứng dụng Android trong
`D:\HocTap\DoAnChuyenNganh\ai-image-english-learning`.

## Mở nhanh trên máy này

Mở PowerShell trong thư mục `ai-image-english-learning\web`:

```powershell
.\Start-Web.ps1
```

Mở **http://127.0.0.1:3000**. Script dùng Node.js trên PATH hoặc runtime Node.js
của Codex có sẵn trên máy; tự khởi động backend ở cổng 8000 nếu chưa chạy.
Giữ cửa sổ PowerShell mở. Ctrl+C dừng web và backend do chính script khởi động;
backend đã chạy từ trước được giữ nguyên. Script không chạy migration hay seed.

Chạy bản production đã build:

```powershell
.\Start-Web.ps1 -Production
```

Nếu PowerShell chặn script theo chính sách của máy, có thể chạy riêng các lệnh
backend và web bên dưới thay vì đổi chính sách hệ thống.

## Cài và chạy bằng lệnh thông thường

Yêu cầu Node.js >=20.9, pnpm và môi trường backend hiện tại.

```powershell
pnpm install --frozen-lockfile
pnpm dev
```

Ở terminal khác, chạy backend từ thư mục `ai-image-english-learning\backend`:

```powershell
.\.venv\Scripts\python.exe -B -m uvicorn main:app --host 127.0.0.1 --port 8000
```

Next.js dùng backend mặc định **http://127.0.0.1:8000**. Muốn đổi, sao chép
`.env.example` thành `.env.local`, sửa `BACKEND_URL`, rồi khởi động lại web.
Dùng `Start-Web.ps1 -WebOnly` khi backend được quản lý riêng hoặc ở máy khác.
Không đặt URL PostgreSQL, mật khẩu database hay JWT secret vào frontend.

## Các chức năng

- Trang tổng quan lấy số liệu thật, mục tiêu ngày, chuỗi học và từ vựng trong kho.
- Kho từ: tìm tiếng Anh/nghĩa tiếng Việt không dấu, chủ đề, A–Z, phân trang,
  bộ lọc từ đã lưu; xem đủ mọi nghĩa, ví dụ và chủ đề của một từ.
- Chủ đề TOEIC Listening và Test 01–10 đọc trực tiếp từ database.
- Đăng ký, đăng nhập, đăng xuất; hồ sơ, CEFR, mục tiêu và giờ nhắc học dùng chung Android.
- Lưu/bỏ lưu từ, Flashcard theo bộ sưu tập hoặc từ đến hạn SRS.
- Quiz 5 chế độ; backend tạo câu/chấm điểm; khôi phục bài đang làm sau tải lại.
- Bắn chữ theo ngẫu nhiên, chủ đề hoặc bộ từ cá nhân; tạm dừng, khôi phục màn,
  lưu điểm, chơi lại và đi tiếp qua API trò chơi hiện tại.
- Phòng tuyến từ vựng trong Trò chơi: 4 đường, Luyện gõ/Luyện nhớ, boss ba lớp mỗi màn 5, làm chậm, phục hồi và lưu kết quả qua API dùng chung Android.
- Nhận diện ảnh từ camera hoặc ảnh chọn/kéo thả. Khi đăng nhập, ảnh có từ nhận diện
  được lưu trên Cloudinary. Lịch sử dùng chung với Android, gồm lưới ảnh 2 cột,
  từ theo từng ảnh và danh sách tất cả từ đã nhận diện. Khách chưa đăng nhập có
  thể xem trước một lượt nhận diện.
- Phát âm bằng SpeechSynthesis của trình duyệt; phụ thuộc giọng tiếng Anh có sẵn.
- Tiến độ, biểu đồ ngày, SRS và thông báo trong ứng dụng.
- Quản trị: thống kê, danh sách người dùng, thêm/sửa chủ đề, xóa chủ đề trống,
  thêm/sửa từ. Form giữ mọi nghĩa/ví dụ và ID để không làm mất dữ liệu PDF.
- Bố cục responsive, menu mobile, trạng thái tải/lỗi/thử lại và hỗ trợ bàn phím.

## Kiến trúc kết nối

```text
Trình duyệt -> Next.js /api/* -> FastAPI -> PostgreSQL
Android ----------------------> FastAPI -> cùng PostgreSQL
```

`src/app/api/[...path]/route.ts` là lớp kết nối với danh sách API được phép.
Token được đặt trong cookie **HttpOnly, SameSite=Lax**; JavaScript frontend
không đọc hoặc ghi token vào localStorage. Mọi thao tác ghi yêu cầu Origin
trùng Host. FastAPI vẫn xác thực và kiểm tra quyền ADMIN cho mỗi yêu cầu.
Response cá nhân không cache. Web không kết nối PostgreSQL trực tiếp.

Các ID bài Quiz/màn chơi được lưu theo user trong localStorage để khôi phục;
chúng không phải token. Flashcard và Quiz giữ UUID/câu trả lời khi thử lại trong
phiên đang mở. Backend bảo đảm việc gửi lại không tính trùng.

## Build và kiểm tra

```powershell
pnpm typecheck
pnpm test
pnpm build
pnpm start
```

Dùng Webpack được Next.js hỗ trợ vì Turbopack trên runtime Windows của máy
phát triển gặp hạn chế IPC loopback. Không cần cài lại hoặc sửa backend.

Kiểm tra trình duyệt dùng **backend thật với database PostgreSQL tạm**, chỉ sao
chép kho từ; không dùng dữ liệu người học đang có. Ảnh trong bài kiểm thử dùng
Cloudinary giả lập, còn YOLO và PostgreSQL chạy thật. File
`tests/isolated_backend.py` chạy từ thư mục backend bằng Python trong `.venv`;
ngừng bằng cách tạo file `web/tests/stop-backend`. Nó tự xóa database tạm.

Chạy một web test riêng ở cổng 3001:

```powershell
$env:BACKEND_URL='http://127.0.0.1:8011'
$env:NEXT_DIST_DIR='.next-test'
pnpm exec next dev --webpack --hostname 127.0.0.1 --port 3001
```

Ở terminal kiểm thử:

```powershell
$env:WEB_TEST_ORIGIN='http://127.0.0.1:3001'
$env:WEB_TEST_ISOLATED='1'
$env:WEB_TEST_WORDS='5000'
$env:WEB_TEST_TOPICS='27'
node tests/browser-check.mjs
```

Sau khi chạy Android QA theo `frontend/docs/QA.md`, có thể kiểm tra ngược tiến độ và nội dung từ Android sang web bằng `node tests/cross-platform-check.mjs` trong cùng môi trường kiểm thử 3001/8011 (giữ `WEB_TEST_ISOLATED=1`).

Test dùng Chrome headless và Playwright của runtime Codex. Trên máy khác,
cấu hình `PLAYWRIGHT_PACKAGE` tới file `package.json` của Playwright đã cài.
Kết quả và ảnh màn hình nằm trong `test-results/` (được Git bỏ qua).

## Triển khai lên mạng

Đây là bản web chạy local có thể build production. Chưa có URL hosting công khai.
Khi triển khai, chạy Next.js trên nền tảng Node.js, đặt `BACKEND_URL` trỏ tới
FastAPI có thể truy cập từ máy chủ Next.js, và dùng HTTPS. Database hiện tại vẫn
do backend quản lý. Không thể dùng static export cho lớp `/api` và cookie phiên này.

Camera yêu cầu HTTPS hoặc localhost và quyền của người dùng. Nhận diện cần các
model/thư viện AI phía backend hoạt động. Để lưu lịch sử ảnh, backend cần cấu
hình Cloudinary và chạy `alembic upgrade head`. Ảnh đã lưu từ trước hiển thị được
nếu đường dẫn còn hoạt động. Kết quả từng từ chỉ gắn với ảnh mới vì các lần lưu
cũ chưa có dữ liệu liên kết đó.
