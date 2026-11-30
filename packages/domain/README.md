# @woms/domain – quy tắc nghiệp vụ

Frontend (bản chạy thử) và backend dùng chung. TypeScript thuần, không biết gì về React, NestJS hay PostgreSQL.

| Thư mục | Chứa gì | Ví dụ |
| --- | --- | --- |
| `src/model` | Khái niệm: kiểu dữ liệu, 21 trạng thái, vai trò, tham số, danh mục | `statuses.ts` = bảng 6.2, `params.ts` = PARAM-01..18 |
| `src/rules` | Cách tính, không đổi dữ liệu | `decision.ts` = D1–D10, `sla.ts` = giờ làm việc |
| `src/commands` | Thao tác đổi dữ liệu, mỗi nghiệp vụ một file | `qc.ts`: nộp kết quả kiểm tra |
| `src/views` | Ai được xem gì | `access.ts` theo vai trò, `public.ts` cho khách |
| `src/data` | Cấu trúc dữ liệu trong bộ nhớ và dữ liệu mẫu | `seed.ts` |
| `test` | Kiểm thử, cùng cách chia như trên | `commands/5-qc-ban-giao.test.ts` |

## Một lệnh có dạng

```ts
tenLenh(db, user, id, version, duLieu)
```

1. Kiểm vai trò → sai thì lỗi 403.
2. Kiểm `version` → người khác vừa sửa thì lỗi 409.
3. Kiểm trạng thái và dữ liệu → sai thì lỗi 422.
4. Đổi dữ liệu, ghi lịch sử, chuyển trạng thái. Bước chuyển không có trong bảng 6.2 thì bị chặn.

Phần dùng chung của các lệnh nằm ở `commands/_shared.ts`.

```bash
npm run test -w @woms/domain
```
