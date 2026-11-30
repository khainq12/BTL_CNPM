// Lệnh sửa chữa: lập từ biên bản chẩn đoán; bỏ giữ linh kiện khi dừng sửa.
import type { User, WarrantyCase, WorkOrder } from '../model/types'
import type { Db } from '../data/db'
import { audit, nameOf, now, uid } from './_shared'

export function createWorkOrder(db: Db, user: User, c: WarrantyCase) {
  const d = c.diagnosis!
  db.counters.wo += 1
  const w: WorkOrder = {
    id: uid('w'),
    code: `WO-${String(db.counters.wo).padStart(4, '0')}`,
    caseId: c.id,
    tasks: d.tasks.map((t, i) => ({ id: `${c.id}-t${i}-${Date.now()}`, title: t.title, minutes: t.minutes, done: false })),
    parts: d.parts.map((p) => ({ partId: p.partId, qty: p.qty, reserved: 0, issued: 0, used: 0, returnPending: 0, returned: 0 })),
    assignHistory: [],
    logs: [],
    createdAt: now(),
  }
  db.workOrders.push(w)
  c.workOrderId = w.id
  c.sla.planConfirmedAt = now()
  audit(db, user.id, 'WO', w.code, `Lập lệnh sửa chữa cho ${c.code}`)
  // Không cần linh kiện thì hệ thống đi tiếp ngay (bảng 6.2: WO_CREATED → READY_TO_REPAIR).
  const next = w.parts.length === 0 ? { to: 'READY_TO_REPAIR' as const, action: 'Không cần linh kiện, sẵn sàng sửa' } : undefined
  return { to: 'WO_CREATED' as const, next }
}

// Dừng sửa giữa chừng: bỏ giữ linh kiện chưa cấp; linh kiện đã cấp mà chưa dùng chờ kho nhận lại (BR-16).
export function releaseWoParts(db: Db, user: User, w: WorkOrder) {
  for (const line of w.parts) {
    if (line.reserved > 0) {
      const part = db.parts.find((x) => x.id === line.partId)!
      part.reserved -= line.reserved
      db.stockMoves.unshift({ id: uid('s'), at: now(), by: user.id, type: 'BO_GIU', partId: line.partId, qty: line.reserved, woCode: w.code, note: 'Dừng sửa' })
      line.reserved = 0
    }
    line.returnPending = line.issued - line.used - line.returned
    line.qty = line.issued // phần chưa cấp không còn cần nữa
  }
  w.parts = w.parts.filter((l) => l.qty > 0)
  // Đề nghị mua do báo thiếu cho lệnh này mà quản lý chưa duyệt thì không còn cần: hệ thống tự hủy.
  // Không ghi người dừng sửa là người hủy (họ không có quyền phê duyệt); nhật ký ghi vào lệnh sửa chữa.
  for (const ap of db.approvals) {
    if (ap.type !== 'MUA_LINH_KIEN' || ap.woId !== w.id || ap.status !== 'CHO_DUYET') continue
    ap.status = 'DA_HUY'
    ap.decidedAt = now()
    ap.decisionNote = `${w.code} dừng sửa (${nameOf(db, user.id)} ghi nhận), không còn cần mua.`
    audit(db, user.id, 'WO', w.code, 'Tự hủy đề nghị mua chưa duyệt vì dừng sửa', ap.title)
  }
}
