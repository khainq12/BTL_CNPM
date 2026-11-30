# Kiến trúc WOMS (bản tích hợp, cập nhật 30/11/2026)

## 1. Nguyên tắc

1. **Một nguồn quy tắc nghiệp vụ.**
   - `packages/domain` chứa toàn bộ quy tắc: 21 trạng thái, bảng chuyển trạng thái, D1–D10, ngưỡng duyệt báo giá, SLA giờ làm việc, kho, phê duyệt.
   - Frontend (bản chạy thử) và backend gọi **cùng một hàm**, nên giao diện và máy chủ không thể kiểm khác nhau.
   - Phần này tách từ `service.ts` của Thực. Mỗi lệnh có dạng `lenh(db, user, ...tham_so)`, thuần, không phụ thuộc nơi lưu dữ liệu.
2. **Máy chủ kiểm lại mọi thứ** (BR-27, AT-14):
   - giao diện chỉ ẩn nút;
   - API kiểm vai trò ở Guard (`@Roles`), kiểm kiểu dữ liệu bằng zod và bỏ khóa lạ;
   - rồi `packages/domain` kiểm quy tắc nghiệp vụ.
3. **Dữ liệu tối thiểu** (NFR-01):
   - `workspaceView` lọc theo vai trò: KTV, kho, QC không nhận SĐT/email khách và chỉ nhận phiếu được giao;
   - không bao giờ trả băm mật khẩu;
   - cổng khách hàng chỉ trả 5 bước công khai.

## 2. Thành phần

| Thư mục | Vai trò |
| --- | --- |
| `packages/domain` | `model/` (kiểu, 21 trạng thái, tham số), `rules/` (D1–D10, SLA, linh kiện), `commands/` (mỗi nghiệp vụ một file), `views/` (quyền xem, dữ liệu cho khách, bảng điều hành), `data/` (dữ liệu mẫu). Xem [README](../packages/domain/README.md) |
| `apps/api` | NestJS: `modules/<tài nguyên>/` (controller REST; riêng phiếu chia `cases`, `warranty`, `repair`, `quality`), `common/` (JWT + RBAC guard, lỗi, zod), `database/state-store.ts` (Unit of Work), `jobs/outbox.worker.ts` (Event Handler), `prisma/` (schema + migration) |
| `apps/staff-web` | Giao diện nhân viên. `src/api/service.ts` chọn `http.ts` (API thật) hoặc `mock.ts` (localStorage) theo `VITE_API_URL`. `features/<màn hình>/`; phiếu bảo hành chia `cases/dialogs` (mỗi thao tác một file), `cases/detail` (mỗi thẻ một file), `cases/components` |
| `apps/portal` | Cổng khách hàng. `src/api.ts` gọi `/api/v1/public/*` |
| `reference` | Bản gốc của Đạt, Nam, Tường Anh, chỉ để đối chiếu. Xem [README](../reference/README.md) |
| `e2e` | Playwright, Page Object (`support/pages.ts`), dựng dữ liệu qua API (`support/api.ts`) |

## 3. Một lệnh ghi đi qua backend như thế nào

```mermaid
sequenceDiagram
  participant UI as staff-web
  participant API as NestJS controller
  participant UoW as StateStore (Unit of Work)
  participant D as @woms/domain
  participant PG as PostgreSQL
  UI->>API: PUT /cases/:id/precheck {version,...} + JWT
  API->>API: AuthGuard (JWT, tài khoản còn hiệu lực, @Roles) · ZodPipe
  API->>UoW: execute({caseId}, db => savePrecheck(db, me, id, version, d))
  UoW->>PG: BEGIN · pg_advisory_xact_lock · nạp phạm vi dữ liệu cần thiết
  UoW->>D: chạy lệnh trên bản trong bộ nhớ
  D-->>UoW: lỗi 403/409/422 → ROLLBACK, hoặc dữ liệu đã đổi
  UoW->>PG: ghi phần khác biệt (UPDATE ... WHERE version = cũ) + case_events + audit_logs + outbox_events
  UoW->>PG: COMMIT
  API-->>UI: {id, code, version, status}
```

- **Đồng thời (NFR-02, EX-14):**
  - khóa tư vấn PostgreSQL buộc các lệnh ghi chạy tuần tự;
  - cột `version` chặn ghi đè, người thao tác sau nhận 409;
  - test TC-021, TC-027, TC-049, TC-050 chạy song song thật trên PostgreSQL.
- **Chống gửi trùng (EX-13):** header `Idempotency-Key` cùng bảng `idempotency_keys`.
- **Transactional Outbox (tài liệu "Event Handler" của Đạt):**
  - mỗi lần tạo phiếu hoặc đổi trạng thái ghi `outbox_events` trong cùng transaction;
  - `OutboxWorker` đọc từng dòng với `FOR UPDATE SKIP LOCKED`, sinh thông báo cho khách (kênh SMS mô phỏng) và mốc khởi tạo SLA, rồi đánh dấu đã xử lý;
  - `notifications.event_id` là khóa duy nhất, nên xử lý lại không gửi trùng (TC-051, TC-052);
  - tiến trình nền còn quét định kỳ: sinh và tự đóng cảnh báo (BR-25, TC-039), gửi lời nhắc báo giá cho khách (PARAM-18). Quét không làm đổi `version` của phiếu nên không gây xung đột với người đang thao tác.

## 4. Đối chiếu schema với ERD/SQL của Nam

| ERD v0.2 / `reference/tv5-nam-sql/01_create_oltp_tables.sql` | Schema Prisma (`apps/api/prisma/schema.prisma`) |
| --- | --- |
| users, roles, user_roles | `users` (enum `Role`: TN, CSKH, DP, KTV, KHO, QC, QL; mỗi tài khoản một vai trò, SUY_LUAN 1.4) |
| customers, devices | `customers` (SĐT duy nhất), `devices` (serial duy nhất) |
| warranty_cases + diagnoses + warranty_decisions + quotations | `warranty_cases`: cột tìm kiếm (status, code, version…), phần lồng nhau (chẩn đoán, kết luận, báo giá, QC, bàn giao, tạm dừng SLA, đổi phương án) ở cột `data` JSONB |
| work_orders + work_tasks + task_assignments + work_order_parts | `work_orders`: công việc, linh kiện (giữ/cấp/dùng/trả), lịch sử phân công ở `data` JSONB |
| parts, inventory_transactions | `parts` (CHECK tồn ≥ 0, giữ ≤ tồn), `stock_moves` |
| inspections, inspection_items, handovers | trong `warranty_cases.data` (qc[], handover) |
| case_status_history, workflow_transitions | `case_events` (lịch sử, seq tăng dần); bảng chuyển trạng thái nằm trong code (`model/statuses.ts`); bước chuyển ngoài bảng bị chặn; có CHECK 21 trạng thái ở CSDL |
| audit_logs | `audit_logs` |
| sla_events | `alerts` (cảnh báo: tình trạng, người xử lý, kết quả; `key` duy nhất để quét lại không trùng) |
| sla_policies, sla_instances | SLA tính từ dữ liệu phiếu (`sla.ts`, PARAM-08/09/16/17); mốc khởi tạo ghi `audit_logs` qua outbox |
| (không có) | `approvals`, `complaints`, `holidays`, `outbox_events`, `notifications`, `idempotency_keys`, `counters` |
| `02_create_dwh_tables.sql` (kho dữ liệu) | chưa tích hợp; ETL từ bảng OLTP trên sang DWH là việc tiếp theo của TV5 |

**Lý do dùng JSONB cho phần lồng nhau:** giữ nguyên mô hình miền mà frontend đã dựng và QA đã kiểm, nên tích hợp nhanh, ít rủi ro lệch. Hai việc còn lại:
- chuẩn hóa thành bảng riêng (quotations, inspections…) khi cần báo cáo SQL trực tiếp;
- ánh xạ sang DWH của Nam.

## 5. Điểm còn mở (cần nhóm quyết hoặc làm tiếp)

| # | Nội dung | Người chốt |
| --- | --- | --- |
| 1 | Các suy luận của TV6 trong `docs/frontend/SUY_LUAN.txt` (vai trò từng bước chuyển, quyền xem phiếu) đã thành quy tắc chạy thật | TV2, TV5 |
| 2 | OTP xác nhận báo giá đang là mã cấu hình (`PORTAL_DEMO_OTP`), chưa gửi SMS thật | TV7, TV1 |
| 3 | Ảnh hiện trạng đang gửi dạng data URL trong JSON (tối đa 10 ảnh, 3 MB/ảnh); cần kho tệp có phân quyền (TC-053) | TV4 |
| 4 | Khóa ghi toàn cục đủ cho một trung tâm; mở rộng nhiều chi nhánh thì đổi sang khóa theo phiếu/linh kiện | TV4 |
| 5 | Kho dữ liệu (`02_create_dwh_tables.sql`) và ETL chưa nối | TV5 |
| 6 | TC-004, 013, 042, 053 chưa có chức năng tương ứng trong tài liệu hợp nhất (xem docs/TESTING.md) | TV2, TV9 |
| 7 | Dùng backend nào làm bản chính: `apps/api` (đang chạy) hay `reference/tv4-dat-backend` | TV1, TV4 |
| 8 | Bước IN_REPAIR → RETURN_PENDING (khách từ chối phương án mới) chưa có dòng trong bảng 6.2. Căn cứ để giữ: BR-09, C14, AT-06 và câu mở đầu mục 6.2. Có test. Đề nghị bổ sung dòng vào bảng | TV2, TV5 |
| 9 | Phần của Tường Anh đã đưa vào 30/11: StRS-04, PARAM-18/04, BR-25, PARAM-15. Các điểm tự suy luận ở `docs/frontend/SUY_LUAN.txt` mục 5, cần xác nhận | TV7, TV2 |
| 10 | FR-14 ghi cảnh báo ở 75% thời hạn, PARAM-09 và mục 6.3 ghi còn 4 giờ làm việc. Phần mềm theo PARAM-09 | TV2 |
| 11 | PARAM-05 (quá 30 ngày chưa nhận máy) mới hiện ở hộp việc CSKH, chưa có cảnh báo gửi quản lý | TV7 |
