# Bản gốc của thành viên (chỉ để đối chiếu)

Code ở đây **không được build, không chạy kiểm thử và không triển khai**. Không sửa tại đây.

| Thư mục | Của ai | Nguồn | Phần đang chạy thật |
| --- | --- | --- | --- |
| `tv4-dat-backend` | Đạt | nhánh `dat`, 28/11 | `apps/api`. Nhóm chưa chốt có chuyển sang bản này hay không |
| `tv5-nam-sql` | Nam | nhánh `Nam`, 27/11 | `apps/api/prisma`. Kho dữ liệu (DWH) và trigger chưa nối |
| `tv7-tuong-anh` | Tường Anh | nhánh `TuongAnh`, 26/11 | `apps/portal`, `packages/domain/src/rules/sla.ts` |

Bản của Tường Anh có ba chức năng **chưa** đưa vào phần đang chạy: lịch sử theo thiết bị, nhắc báo giá (PARAM-18), leo thang cảnh báo SLA.

Lưu ý: `tv4-dat-backend` có khóa JWT dự phòng viết sẵn trong code và mật khẩu mẫu đơn giản. Không dùng bản này để triển khai khi chưa sửa.
