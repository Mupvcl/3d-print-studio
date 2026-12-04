# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Primary customers:** Sinh viên FPT Polytechnic (FPOLY) nộp bài in 3D theo lớp và MSSV, cùng khách lẻ bên ngoài trường đặt in 3D.
- **Secondary users (Operators):** Chủ xưởng (`owner`) và các bạn đồng quản lý (`manager`) được chia sẻ quyền nhận file, báo lỗi, tính giá, theo dõi tiến độ in và đối soát hoa hồng.

## Product Purpose

Nền tảng tiếp nhận đơn in 3D trực tuyến 24/24 thông qua link Google Drive: khách gửi nhanh file và thông số in, tra cứu trạng thái / lỗi file để sửa kịp thời và quét mã VietQR thanh toán; đội ngũ xưởng quản lý đơn tập trung theo lớp, tính giá theo gram/giờ, tự đổi tên file tải về theo Họ tên + MSSV, và đối soát chia hoa hồng 30% (áp dụng cho cả chuyển khoản lẫn tiền mặt).

## Positioning

Gửi link Google Drive đặt in 3D cực nhanh mà **không cần tạo tài khoản**, báo lỗi file sớm để sinh viên kịp hạn đồ án và báo giá minh bạch theo gram/giờ, đồng thời giữ thông tin số tiền báo giá riêng tư theo MSSV của từng khách.

## Operating Context

- **Customer workflow:** Mở web (thường trên điện thoại hoặc laptop) -> nhập Họ tên, MSSV, Lớp và dán link Google Drive công khai -> nhập MSSV để mở khóa xem báo giá riêng -> sửa link nếu xưởng báo lỗi -> thanh toán qua VietQR hoặc tiền mặt tại xưởng -> theo dõi trạng thái `Đã in xong` / `Đã giao`.
- **Workshop & manager workflow:** Lọc đơn theo lớp -> tải file tự động gắn `<Họ Tên> - <MSSV>` (hoặc mở Drive với file > 4.2MB / thư mục) -> báo lỗi hoặc tính giá theo gram/giờ -> cập nhật trạng thái in -> Chủ xưởng xác nhận đã thanh toán (`transfer` hoặc `cash`) -> đối soát và quét QR trả 30% hoa hồng cho quản lý phụ trách.
- **Deployment environment:** Express.js + Vanilla HTML/CSS/JS chạy serverless trên Vercel, lưu trữ trên Supabase PostgreSQL, không bắt buộc người dùng cài phần mềm chuyên dụng.

## Capabilities and Constraints

- **Khách không cần đăng nhập:** Toàn bộ luồng gửi đơn, tra cứu, gửi lại link lỗi và lấy mã QR thanh toán hoạt động không cần tài khoản khách hàng.
- **Phân quyền chặt giữa Chủ xưởng và Đồng quản lý:** Chỉ `owner` được sửa cài đặt xưởng/đơn giá, xác nhận thanh toán khách (`isPaid`, `paymentMethod`), chỉnh `%` hoa hồng và bấm quyết toán hoa hồng; `manager` chỉ xử lý nhận file, báo lỗi, cập nhật tiến độ in và nhập STK cá nhân (bắt buộc 6–20 ký tự).
- **Bảo mật dữ liệu công khai:** `/api/public/bootstrap` ẩn `quotePrice`, `quoteNote`, `weightGrams`, `printHours` và che một phần MSSV của các đơn khác; chỉ mở khóa đầy đủ khi khớp MSSV đã nhập.
- **Giới hạn tải proxy Drive:** Vercel Free giới hạn kích thước phản hồi nên `/api/admin/orders/:id/download` hỗ trợ tải trực tiếp file đơn lẻ ≤ `4.2MB`; file lớn hơn hoặc thư mục chuyển về nút mở Drive + copy tag `Họ Tên - MSSV`.
- **Ngôn ngữ giao diện:** Tiếng Việt có dấu đầy đủ, thuật ngữ ngắn gọn.

## Brand Commitments

- **Tên thương hiệu chính thức:** `Xưởng in 3D FPOLY`
- **Giọng điệu & UI copy:** Ngắn gọn, trực diện, ít chữ giải thích dư thừa, ưu tiên hiển thị tác vụ chính ngay màn hình đầu tiên.

## Evidence on Hand

- Ứng dụng web hoàn chỉnh tại `public/index.html`, `public/app.js`, `public/style.css`, `lib/createApp.js`, `lib/db.js`, `supabase_schema.sql` (chạy live tại `https://3d-print-studio-lovat.vercel.app/`).
- Hướng dẫn thiết kế hiện có tại `DESIGN.md`.

## Product Principles

1. **Tối giản thao tác, không rào cản:** Khách gửi link Drive và tra cứu đơn ngay lập tức, không ép đăng ký tài khoản và không nhồi hướng dẫn dài dòng.
2. **Minh bạch nhưng riêng tư:** Khách nắm rõ tiến độ và lỗi file của mình kịp hạn đồ án, nhưng không thấy giá tiền đơn của người khác.
3. **Sẵn sàng vận hành xưởng nhỏ:** Mọi khâu từ tải file đúng tên sinh viên đến thu tiền mặt/chuyển khoản và chia hoa hồng 30% đều thực hiện gọn trong một nơi.
