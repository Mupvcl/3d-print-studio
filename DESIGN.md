# DESIGN.md — Xưởng in 3D FPOLY (Impeccable Design System)

## Purpose & Aesthetic Direction
- **Product:** Xưởng in 3D FPOLY — Hệ thống tiếp nhận đơn in 3D qua Google Drive, báo giá theo gram/giờ, thanh toán VietQR hoặc tiền mặt và chia hoa hồng 30% theo lớp.
- **Direction:** **Instruction Manual / Drafting Blueprint (Cam – Trắng)** — lấy cảm hứng từ sách hướng dẫn lắp ráp kỹ thuật: nền giấy kem-cam siêu nhẹ kẻ ô kỹ thuật mảnh `24px`, các khung làm việc trắng sạch đóng khung đường viền nét mảnh `1.5px` sắc nét, nút bấm vuông vắn dứt khoát và không dùng bóng mờ hay nền gradient kiểu AI đại trà.

## Colors
- `--paper`: `#ffffff` — Nền trắng sạch chủ đạo (tông cam – trắng)
- `--surface`: `#ffffff` — Mặt phẳng trắng cho form, bảng đơn và hộp thoại
- `--surface-subtle`: `oklch(95.5% 0.036 44)` — Nền phụ cam nhạt cho thanh lọc, tiêu đề bảng và ghi chú
- `--ink`: `oklch(18% 0.018 42)` — Chữ chính độ tương phản cao
- `--ink-secondary`: `oklch(34% 0.02 42)` — Chữ nhãn form và mô tả phụ
- `--ink-muted`: `oklch(44% 0.02 45)` — Chữ metadata (đảm bảo ≥ 4.5:1 trên nền sáng)
- `--line`: `oklch(22% 0.02 42)` — Đường viền chính `1.5px` sắc nét kiểu bản vẽ kỹ thuật
- `--border`: `oklch(82% 0.025 50)` — Đường chia ô bên trong bảng và danh sách
- `--accent`: `#F37021` — Cam thương hiệu FPT Polytechnic chính thức
- `--accent-hover`: `#E05D10` — Cam đậm khi hover
- `--accent-fg`: `#18130F` — Chữ đen đậm trên nền cam `#F37021` (đạt tương phản > 7:1)
- `--accent-soft`: `#FFF1E6` — Nền nhấn cam nhạt cho trạng thái đang chọn & callout
- Semantic:
  - `--ok`: `oklch(44% 0.14 152)` (Đã in xong / Đã xác nhận)
  - `--info`: `oklch(45% 0.15 248)` (Đang in / Chuyển khoản)
  - `--warn`: `oklch(48% 0.14 68)` (Chờ xử lý)
  - `--danger`: `oklch(49% 0.19 25)` (File lỗi)

## Typography
- **Display / Headings:** `'Archivo', 'Be Vietnam Pro', sans-serif` — Rõ nét kỹ thuật, hỗ trợ tiếng Việt
- **Body / UI:** `'Be Vietnam Pro', sans-serif` — Tối ưu dấu tiếng Việt ở 13–15px
- **Tabular & Codes (MSSV, giá tiền, gram, giờ in):** `'JetBrains Mono', monospace` (`font-variant-numeric: tabular-nums`)

## Components
- **Framed Blueprint Cards:** Khung nền trắng `#ffffff`, viền `1.5px solid var(--line)`, bo góc `8px`, không đổ bóng mờ.
- **Tactile Outline & Primary Buttons:** Viền `1.5px solid var(--line)`, bo góc `6px`; nút chính nền cam `--accent` chữ trắng, nút phụ nền trắng viền đậm.
- **Segmented Metric Strip & Ledger Rows:** Dải thống kê chia ô bằng đường kẻ mảnh `1px`, thẻ đơn hàng dùng viền kín thay cho thanh viền một bên.
- **Visible Focus & Browser Surfaces:** `outline: 2px solid var(--accent-bright)`, `::selection` nền cam chữ trắng, `caret-color: var(--accent-bright)`.
