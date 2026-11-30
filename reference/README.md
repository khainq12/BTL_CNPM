# Bản gốc của thành viên (chỉ để đối chiếu)

Code ở đây **không được build, không chạy kiểm thử và không triển khai**. Không sửa tại đây.

| Thư mục | Của ai | Nguồn | Phần đang chạy thật |
| --- | --- | --- | --- |
| `tv4-dat-backend` | Đạt | nhánh `dat`, 28/11 | `apps/api`. Nhóm chưa chốt có chuyển sang bản này hay không |
| `tv5-nam-sql` | Nam | nhánh `Nam`, 27/11 | `apps/api/prisma`. Kho dữ liệu (DWH) và trigger chưa nối |
| `tv7-tuong-anh` | Tường Anh | nhánh `TuongAnh`, 26/11 | `apps/portal`, `packages/domain/src/rules/sla.ts` |

Từ bản của Tường Anh, hệ thống đang chạy đã nhận: lịch sử thiết bị với linh kiện đã thay và hạn bảo hành sau sửa (StRS-04), nhắc báo giá (PARAM-18, PARAM-04), xử lý và chuyển quản lý cảnh báo (BR-25), cảnh báo chờ linh kiện (PARAM-15). Khác bản gốc một điểm: cảnh báo khi còn 4 giờ làm việc (PARAM-09) thay cho 75% thời hạn.

Lưu ý: `tv4-dat-backend` có khóa JWT dự phòng viết sẵn trong code và mật khẩu mẫu đơn giản. Không dùng bản này để triển khai khi chưa sửa.
