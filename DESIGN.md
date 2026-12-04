# DESIGN.md — 3D Print Studio (Impeccable Design Contract)

## 1. Purpose & Aesthetic Direction
- **Product:** 3D Print Studio — Nền tảng nhận đơn in 3D qua Google Drive, báo giá theo gram/giờ, thanh toán VietQR và theo dõi tiến độ theo lớp.
- **Direction:** **Precision Manufacturing Editorial** (lấy cảm hứng từ xưởng chế tạo 3D hiện đại & bố cục Swiss Architectural, loại bỏ hoàn toàn "AI slop" như nền tím-xanh gradient, font mặc định, viền đổ bóng nặng và card lồng card).

## 2. Color System (OKLCH)
- `--paper`: `oklch(98.2% 0.004 80)` — Nền giấy ấm, giảm chói mắt
- `--surface`: `oklch(100% 0 0)` — Mặt phẳng làm việc chính
- `--surface-subtle`: `oklch(96.5% 0.005 80)` — Nền vùng nhập phụ (flat, không đổ bóng)
- `--ink`: `oklch(18% 0.012 250)` — Chữ chính độ tương phản cao
- `--ink-muted`: `oklch(45% 0.012 250)` — Chữ phụ đạt chuẩn WCAG AA
- `--border`: `oklch(89% 0.008 80)` — Đường kẻ mảnh 1px
- `--accent`: `oklch(62% 0.19 36)` — Cam chế tạo (Precision Filament Terracotta) cho điểm nhấn & trạng thái focus
- Semantic:
  - `--ok`: `oklch(50% 0.15 150)` (Đã in xong)
  - `--info`: `oklch(50% 0.16 250)` (Đang in / Thanh toán)
  - `--warn`: `oklch(62% 0.16 70)` (Chờ xử lý)
  - `--danger`: `oklch(52% 0.2 25)` (File lỗi)

## 3. Typography Scale
- **Display / Headings:** `'Space Grotesk', sans-serif` (cứng cáp, kỹ thuật, hỗ trợ tiếng Việt)
- **Body / UI:** `'Be Vietnam Pro', sans-serif` (tối ưu dấu tiếng Việt, thoáng rõ ở 13–15px)
- **Technical Data (MSSV, giá tiền, gram, giờ in):** `'JetBrains Mono', monospace` với `font-variant-numeric: tabular-nums`

## 4. Layout & Anti-Slop Rules
- **Asymmetric Workspace Split:** Cột gửi đơn 420px (sticky trên desktop) + dòng theo dõi đơn hàng trực tiếp, không dùng hero box gradient tím-xanh đối xứng nhàm chán.
- **No Nested Card-in-Card:** Thẻ đơn hàng là danh sách phân tách bằng đường kẻ mảnh `1px` (`ledger rows`), không nhồi khung lồng khung.
- **Visible Keyboard Focus:** `2px solid var(--accent)` với `outline-offset: 2px`.
- **GSAP ScrollTrigger:** Chỉ dùng để hỗ trợ nhịp điệu cuộn (progress bar mảnh, reveal nhẹ nhàng, tôn trọng `prefers-reduced-motion`).
