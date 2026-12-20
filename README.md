# Chợ Job Bình An

Ứng dụng quản lý công việc theo dự án và tính lương theo tháng.

## Quy trình

1. Tạo công việc trong dự án, nhập đơn giá và khối lượng hoặc tổng tiền công. Có thể giao trực tiếp cho nhân viên hoặc mở việc để nhân viên nhận.
2. Nhân viên thực hiện và gửi phần việc đã hoàn thành để duyệt.
3. Người quản lý kiểm tra kết quả, duyệt hoặc trả lại phần việc cần sửa.
4. Bảng lương tổng hợp các phần việc đã duyệt và các khoản nhập tay theo từng người. Phần việc chờ duyệt được theo dõi riêng.

## Dữ liệu

- Trên Railway, đặt `DATABASE_URL` trỏ tới PostgreSQL của ứng dụng. Khi khởi động, máy chủ chuẩn bị các bảng nhân viên, công việc, lương nhập tay và thiết lập.
- Khi chạy thử trên máy và không đặt `DATABASE_URL`, các thay đổi được ghi vào `data/db.json`. Dùng dữ liệu mẫu khi thử nghiệm.
- Hai thiết lập lương là `employment_status` và `payroll_contract_salaries`. Các thiết lập khác đã lưu trước đây vẫn nằm trong cơ sở dữ liệu.
- Ứng dụng đã ngừng đồng bộ giao dịch, nhận webhook ngân hàng và tính dòng tiền. Các bảng giao dịch và báo cáo cũ được giữ nguyên. Nếu nhà cung cấp vẫn gửi webhook về địa chỉ cũ, có thể tắt cấu hình đó ở phía nhà cung cấp.

## Chạy thử

Dùng Node.js 22.18 trở lên và npm.

```sh
npm ci
npm run dev
```

Mở [localhost:3000](http://localhost:3000).

## Kiểm tra trước khi triển khai

```sh
npm test
npx tsc --noEmit
npm run build
```

Chạy bản đã biên dịch bằng `npm start`.
