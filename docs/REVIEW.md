# Hướng dẫn kiểm tra và review code

## 1. Nhìn nhanh cả dự án

```text
packages/domain      Quy tắc nghiệp vụ (chỗ DUY NHẤT quyết định đúng/sai)
apps/api             Backend: nhận yêu cầu, gọi quy tắc, ghi PostgreSQL
apps/staff-web       Giao diện nhân viên
apps/portal          Cổng khách hàng
e2e                  Kiểm thử trên trình duyệt thật
docs                 Tài liệu
reference            Bản gốc của thành viên, chỉ để đối chiếu, không chạy
```

Mọi thao tác đi theo một đường: **nút bấm → API → lệnh nghiệp vụ → cơ sở dữ liệu**. Review theo đúng đường đó.

## 2. Tìm code theo bước quy trình

Tên file gần như giống nhau ở các tầng. Ví dụ xem bước kết luận bảo hành: mở `eligibility.ts` (quy tắc), `eligibility.tsx` (hộp thoại) và file test số 2.

| Bước | Quy tắc `packages/domain/src/commands/` | API `apps/api/src/modules/` | Giao diện `apps/staff-web/src/features/` | Test `packages/domain/test/commands/` |
| --- | --- | --- | --- | --- |
| 1. Tiếp nhận | `intake.ts`, `online-request.ts` | `cases/cases` | `intake/`, `cases/dialogs/intake` | `1-tiep-nhan` |
| 2. Kiểm tra sơ bộ | `precheck.ts` | `cases/warranty` | `cases/dialogs/precheck` | `2-ket-luan-bao-hanh` |
| 3. Giao KTV | `assignment.ts` | `cases/warranty`, `cases/repair` | `dispatch/`, `cases/dialogs/assign` | `4-kho-sua-chua` |
| 4. Chẩn đoán | `diagnosis.ts` | `cases/warranty` | `cases/dialogs/diagnosis` | `2-…`, `3-chan-doan-phuong-an` |
| 5. Kết luận, báo giá | `eligibility.ts`, `quote.ts` | `cases/warranty` | `cases/dialogs/eligibility`, `quote` | `2-ket-luan-bao-hanh` |
| 6. Linh kiện, sửa chữa | `work-order.ts`, `warehouse.ts`, `inventory.ts`, `repair.ts`, `plan-change.ts` | `work-orders`, `inventory`, `cases/repair` | `inventory/`, `cases/dialogs/repair`, `plan-change` | `3-…`, `4-kho-sua-chua` |
| 7. QC | `qc.ts` | `cases/quality` | `queues/`, `cases/dialogs/qc` | `5-qc-ban-giao` |
| 8. Bàn giao | `handover.ts` | `cases/quality` | `cases/dialogs/handover` | `5-qc-ban-giao` |
| Phê duyệt | `approvals.ts` | `approvals` | `approvals/` | `2-…`, API: `cases/phe-duyet-dieu-hanh` |
| Khiếu nại, hủy | `complaints.ts`, `intake.ts` | `complaints`, `cases/cases` | `complaints/` | `6-nhat-ky-huy-khieu-nai` |
| Cảnh báo, nhắc báo giá | `alerts.ts`, `rules/alerts.ts` | `alerts`, việc nền ở `apps/api/src/jobs` | `alerts/` | `8-canh-bao`, API: `platform/canh-bao` |
| Tài khoản, lịch | `users.ts`, `calendar.ts`, `auth.ts` | `admin`, `auth` | `admin/`, `auth/` | API: `auth/` |
| Cổng khách hàng | `quote.ts`, `online-request.ts`, `views/public.ts` | `public` | `apps/portal/src` | `7-cong-khach-hang` |

## 3. Ai review phần nào

Bảng này là đề xuất theo phân công, trưởng nhóm sửa khi cần.

| Phần | Người review chính | Đối chiếu với |
| --- | --- | --- |
| `packages/domain/src/rules`, `model/statuses.ts`, `model/params.ts` | Tuấn (TV2) | Tài liệu hợp nhất 12/11: bảng 6.2, D1–D10, PARAM |
| `apps/api` | Đạt (TV4) | `reference/tv4-dat-backend` |
| `apps/api/prisma` | Nam (TV5) | `reference/tv5-nam-sql` |
| `apps/staff-web` | Thực (TV6) | Báo cáo TV6, `docs/frontend/SUY_LUAN.txt` |
| `apps/portal`, `rules/sla.ts`, `views/public.ts` | Tường Anh (TV7) | `reference/tv7-tuong-anh` |
| Sơ đồ so với code | Khánh (TV8) | `docs/thiet-ke` |
| `*/test`, `e2e`, `docs/qa` | Hoài (TV9) | Bộ 58 TC |
| `.github`, `scripts`, `docs` | Khải | – |

## 4. Cách review một thay đổi

1. Đọc mô tả Pull Request: sửa vì điều nào trong tài liệu (BR, D, PARAM, TC)?
2. Đọc **test trước**. Test nói phần mềm phải làm gì.
3. Đọc file quy tắc. Hỏi ba câu:
   - Đúng vai trò mới được làm?
   - Đúng trạng thái mới được làm?
   - Dữ liệu sai thì báo lỗi và **không đổi gì** trong cơ sở dữ liệu?
4. Đọc API: có `@Roles`, có kiểm kiểu dữ liệu (zod), có gửi `version`?
5. Đọc giao diện sau cùng. Giao diện chỉ giúp dễ dùng, không thay được kiểm tra ở backend.
6. Chạy lại:

```bash
npm run format:check
npm run typecheck
npm run test:unit
npm run db:local      # cửa sổ khác
npm run test:api
npm run test:e2e
```

## 5. Quy ước khi thêm code

- Quy tắc mới: viết ở `packages/domain`, kèm test. Không viết quy tắc trong controller hay trong màn hình.
- Một nghiệp vụ một file. Hộp thoại mới đặt ở `features/cases/dialogs`.
- Tên test bắt đầu bằng mã TC (nếu có): `TC-021 | ...`.
- Commit **chỉ di chuyển file** tách riêng với commit **đổi logic**, để người review không bị lẫn.
- `reference/` không sửa. Cần dùng ý tưởng ở đó thì viết lại vào `packages` hoặc `apps`.
- Trước khi sửa tiếp trên nhánh cũ, đưa nhánh lên bản mới: `git fetch`, `git checkout <nhánh>`, `git merge --ff-only origin/main`. Nhánh nào chưa có commit mới thì lên thẳng, không xung đột.
- Nếu đã sửa trên cấu trúc cũ: file bị tách (`actions.tsx`, `detail.tsx`, `rules.ts`, `commands.ts`) phải chép tay sang file mới. Git có thể gộp `rules.ts` **không báo lỗi nhưng vào sai file**.
