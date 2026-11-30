// Phần dùng chung của mọi lệnh: kiểm quyền, kiểm phiên bản (409), đổi trạng thái theo bảng 6.2, ghi lịch sử và nhật ký.
import { openPause } from '../rules/sla'
import { CASE_STATUS, isTransition } from '../model/statuses'
import type { Approval, ApprovalType, AuditEntry, CaseStatus, Role, User, WarrantyCase, WorkOrder } from '../model/types'
import type { Db } from '../data/db'
import { ApiError } from '../model/errors'

// Lớp gọi "API". Mỗi hàm tương ứng một endpoint REST dự kiến của TV4 (ghi ở comment).
// Quy tắc nghiệp vụ được kiểm tra lại ở đây, không chỉ dựa vào việc ẩn nút trên giao diện (BR-27, AT-14).

export const now = () => new Date().toISOString()

// randomUUID chỉ có trong secure context (https/localhost); trang mở qua http thường thì dùng Math.random.
const rand = () =>
  globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID().replace(/-/g, '') : Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)

export const uid = (p: string) => `${p}-${rand().slice(0, 12)}`

export function need(user: User, roles: Role[]) {
  if (!roles.includes(user.role)) throw new ApiError(403, 'Tài khoản của bạn không có quyền thực hiện thao tác này.')
}

export function audit(db: Db, by: string, entity: AuditEntry['entity'], ref: string, action: string, detail?: string) {
  db.audit.unshift({ id: uid('log'), at: now(), by, entity, ref, action, detail })
}

export function findCase(db: Db, id: string) {
  const c = db.cases.find((x) => x.id === id)
  if (!c) throw new ApiError(404, 'Không tìm thấy phiếu. Phiếu có thể đã bị hủy.')
  return c
}

export function findWo(db: Db, id?: string) {
  const w = db.workOrders.find((x) => x.id === id)
  if (!w) throw new ApiError(404, 'Không tìm thấy lệnh sửa chữa.')
  return w
}

// Mọi thay đổi trên phiếu đi qua đây: kiểm tra phiên bản (EX-14), tăng version, ghi lịch sử và audit (BR-28).
export function onCase(db: Db, user: User, caseId: string, version: number, action: string, fn: (c: WarrantyCase, db: Db) => StepResult) {
  const c = findCase(db, caseId)
  if (c.version !== version) throw new ApiError(409, `Phiếu ${c.code} vừa được người khác cập nhật. Tải lại để xem thay đổi mới nhất trước khi thao tác tiếp.`)
  const from = c.status
  const r = fn(c, db) || {}
  if (r.to) setStatus(c, r.to)
  c.version += 1
  c.events.push({ at: now(), by: user.id, action, from: r.to ? from : undefined, to: r.to, note: r.note })
  audit(db, user.id, 'PHIEU', c.code, action, r.to ? `${CASE_STATUS[from].label} → ${CASE_STATUS[r.to].label}${r.note ? ` · ${r.note}` : ''}` : r.note)
  if (r.next) {
    const mid = c.status
    setStatus(c, r.next.to)
    c.events.push({ at: now(), by: user.id, action: r.next.action, from: mid, to: r.next.to })
    audit(db, user.id, 'PHIEU', c.code, r.next.action, `${CASE_STATUS[mid].label} → ${CASE_STATUS[r.next.to].label}`)
  }
  return c
}

// Kết quả một lệnh: chuyển sang trạng thái nào; "next" là bước hệ thống tự đi tiếp (vẫn phải có trong bảng 6.2).
type StepResult = { to?: CaseStatus; note?: string; next?: { to: CaseStatus; action: string } } | void

// Chỗ duy nhất đổi trạng thái phiếu: chỉ nhận bước chuyển có trong bảng 6.2 (statuses.ts).
export function setStatus(c: WarrantyCase, to: CaseStatus) {
  if (!isTransition(c.status, to)) throw new ApiError(422, `Không được chuyển từ "${CASE_STATUS[c.status].label}" sang "${CASE_STATUS[to].label}".`)
  c.status = to
}

export function expectStatus(c: WarrantyCase, ...s: CaseStatus[]) {
  if (!s.includes(c.status)) throw new ApiError(422, `Phiếu đang ở trạng thái "${CASE_STATUS[c.status].label}", không thực hiện được thao tác này.`)
}

export function newApproval(db: Db, user: User, type: ApprovalType, a: Partial<Approval> & { title: string; detail: string }) {
  const ap: Approval = { id: uid('ap'), type, requestedBy: user.id, requestedAt: now(), status: 'CHO_DUYET', ...a }
  db.approvals.unshift(ap)
  return ap
}

export function endPause(c: WarrantyCase, reason: 'CHO_LINH_KIEN' | 'CHO_XAC_NHAN_GIA') {
  const p = openPause(c, reason)
  if (p) p.end = now()
}

// Bỏ khoảng trắng hai đầu và ký tự vô hình (zero-width), để chuỗi "trông trống" bị coi là trống.
export const clean = (s: string) => s.replace(/[\u200B-\u200D\u2060\uFEFF]/g, '').trim()

export function nameOf(db: Db, id?: string) {
  return db.users.find((u) => u.id === id)?.name ?? '—'
}

// Công việc, linh kiện, tiền công của phương án sửa. Số âm, số lẻ hoặc linh kiện lạ làm sai báo giá và tồn kho.
export function validatePlan(db: Db, d: { tasks: { title: string; minutes: number }[]; parts: { partId: string; qty: number }[]; labor: number }) {
  const tasks = d.tasks.map((t) => ({ title: clean(t.title ?? ''), minutes: t.minutes }))
  if (tasks.some((t) => !t.title)) throw new ApiError(422, 'Tên công việc không được để trống.')
  if (tasks.some((t) => !Number.isSafeInteger(t.minutes) || t.minutes < 0)) throw new ApiError(422, 'Thời gian dự kiến của công việc không hợp lệ.')
  if (d.parts.some((p) => !db.parts.some((x) => x.id === p.partId))) throw new ApiError(422, 'Linh kiện không có trong danh mục kho.')
  if (d.parts.some((p) => !Number.isSafeInteger(p.qty) || p.qty < 1)) throw new ApiError(422, 'Số lượng linh kiện phải là số nguyên từ 1 trở lên.')
  if (new Set(d.parts.map((p) => p.partId)).size !== d.parts.length) throw new ApiError(422, 'Một linh kiện chỉ khai một dòng. Gộp số lượng lại.')
  if (!Number.isFinite(d.labor) || d.labor < 0) throw new ApiError(422, 'Tiền công không được âm.')
  return tasks
}

// Dữ liệu căn cứ đổi thì kết luận hoặc phê duyệt ngoại lệ trước đó không còn giá trị.
export function resetConclusion(c: WarrantyCase) {
  if (c.quotes.at(-1)?.status === 'DA_DUYET') throw new ApiError(422, 'Báo giá đã được quản lý duyệt. Gửi khách hoặc kết luận lại trước khi đổi căn cứ.')
  c.eligibility = undefined
}

export function onWo(
  db: Db,
  user: User,
  woId: string,
  action: string,
  fn: (w: WorkOrder, c: WarrantyCase, db: Db) => { to?: CaseStatus; note?: string } | void
) {
  const w = findWo(db, woId)
  const c = findCase(db, w.caseId)
  const from = c.status
  const r = fn(w, c, db) || {}
  if (r.to && r.to !== from) {
    setStatus(c, r.to)
    c.version += 1
    c.events.push({ at: now(), by: user.id, action, from, to: r.to, note: r.note })
  } else if (r.note) {
    c.version += 1
    c.events.push({ at: now(), by: user.id, action, note: r.note })
  }
  audit(db, user.id, 'WO', w.code, action, r.note)
}
