# Điểm Tin Việt Nam — Trang Web Tin Tức Chính Trị & Xã Hội Tự Động

Trang web tự động cập nhật hằng ngày tin tức **Chính trị – Chính sách**, **Xã hội – Dân sinh**, và **Pháp luật – An ninh** từ các nguồn báo chí chính thống Việt Nam:
- **Báo Điện tử Chính phủ** (`baochinhphu.vn`)
- **Báo Nhân Dân** (`nhandan.vn`)
- **VietnamPlus — TTXVN** (`vietnamplus.vn`)
- **VTV News** (`vtv.vn`)
- **VnExpress** (`vnexpress.net`)
- **Báo Thanh Niên** (`thanhnien.vn`)
- **Báo Tuổi Trẻ** (`tuoitre.vn`)
- **Báo Dân trí** (`dantri.com.vn`)
- **Báo Công an nhân dân** (`cand.com.vn`)

## Tính năng nổi bật
- **Tự động cập nhật 2 lần/ngày** (06:30 sáng & 18:00 tối giờ Việt Nam) qua GitHub Actions, miễn phí 100%.
- **Gộp tin trùng thông minh**: Nếu nhiều tờ báo cùng đưa 1 sự kiện sẽ tự gom lại kèm link các nguồn liên quan.
- **Tóm tắt khách quan bằng Gemini AI** *(tùy chọn)* — có cơ chế dự phòng bằng RSS gốc nếu chưa gắn khóa API.
- **Thông báo kép**:
  1. **Telegram Bot**: Tự gửi 5 tin nổi bật mỗi sáng + link mở web về điện thoại.
  2. **Thông báo trình duyệt (Browser Notification)**: Cài giờ nhắc đọc ngay trên web.
- **🎧 Nghe đọc bản tin buổi sáng** bằng giọng nói tiếng Việt (Web Speech API).
- **Chế độ Sáng/Tối**, **Lưu bài đọc sau**, **Tìm kiếm & lọc theo tờ báo / ngày cũ**, hỗ trợ **PWA** cài như app điện thoại.

---

## Cách đưa lên mạng & chạy tự động 100% miễn phí (5 phút)

### Bước 1: Đưa thư mục dự án lên GitHub
1. Tạo 1 repository mới trên https://github.com (đặt tên ví dụ `diem-tin-viet-nam`, để **Public**).
2. Tải toàn bộ các tệp và thư mục trong `vn-news-digest` lên repository đó (bao gồm cả thư mục `.github/workflows/daily-news.yml`).

### Bước 2: Bật trang web trên GitHub Pages
1. Vào **Settings** → **Pages**.
2. Ở mục **Build and deployment** → **Branch**: chọn `main` và thư mục `/ (root)` → bấm **Save**.
3. Đợi ~1 phút sẽ có đường link trang web thật: `https://<ten-github-cua-ban>.github.io/diem-tin-viet-nam/`.

### Bước 3: Bật thông báo Telegram & AI tóm tắt (Tùy chọn, miễn phí)
Vào **Settings** → **Secrets and variables** → **Actions** → bấm **New repository secret** và thêm các biến sau:

| Tên Secret | Cách lấy miễn phí | Bắt buộc? |
| :--- | :--- | :--- |
| `TELEGRAM_BOT_TOKEN` | Nhắn `@BotFather` trên Telegram → gõ `/newbot` → lấy token | Để nhận thông báo Telegram |
| `TELEGRAM_CHAT_ID` | Nhắn tin cho bot vừa tạo, rồi nhắn `@userinfobot` để lấy ID số của bạn | Để nhận thông báo Telegram |
| `SITE_URL` | Dán link GitHub Pages của bạn (VD: `https://ten.github.io/diem-tin-viet-nam/`) | Để gắn link mở web trong tin Telegram |
| `GEMINI_API_KEY` | Lấy miễn phí tại https://aistudio.google.com/apikey | Để bật AI tóm tắt điểm tin |

### Bước 4: Chạy thử ngay
Vào tab **Actions** trên GitHub → chọn **Cap Nhat Diem Tin Hang Ngay** → bấm **Run workflow** → đợi 20 giây là trang web tự có tin mới nhất và gửi thông báo về Telegram!
