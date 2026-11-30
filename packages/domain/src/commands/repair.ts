// Bước 6 – Sửa chữa (KTV). BR-13, BR-19.
import { openChange } from '../rules/plan-change'
import type { User } from '../model/types'
import type { Db } from '../data/db'
import { ApiError } from '../model/errors'
import { audit, clean, expectStatus, findCase, findWo, need, now, onCase } from './_shared'

export function startRepair(db: Db, user: User, id: string, v: number) {
  need(user, ['KTV'])
  return onCase(db, user, id, v, 'Bắt đầu sửa chữa', (c, db) => {
    expectStatus(c, 'ASSIGNED', 'REWORK')
    const w = findWo(db, c.workOrderId)
    if (w.technicianId !== user.id) throw new ApiError(403, 'Lệnh sửa chữa được giao cho kỹ thuật viên khác.')
    const missing = w.parts.filter((p) => p.issued < p.qty)
    if (missing.length) throw new ApiError(422, 'Chưa nhận đủ linh kiện từ kho (BR-13).')
    if (c.status === 'REWORK') {
      const last = c.qc.at(-1)
      w.tasks.push({ id: `${w.id}-rw${c.reworkCount}`, title: `Xử lý lại: ${last?.defect ?? 'theo kết quả QC'}`, minutes: 30, done: false })
    }
    w.startedAt ??= now()
    return { to: 'IN_REPAIR' }
  })
}

export function toggleTask(db: Db, user: User, woId: string, taskId: string) {
  need(user, ['KTV'])
  const w = findWo(db, woId)
  if (w.technicianId !== user.id) throw new ApiError(403, 'Lệnh sửa chữa được giao cho kỹ thuật viên khác.')
  const c = findCase(db, w.caseId)
  if (c.status !== 'IN_REPAIR') throw new ApiError(422, 'Chỉ cập nhật công việc khi đang sửa.')
  if (openChange(c)) throw new ApiError(422, 'Đang chờ xác nhận đổi phương án. Tạm ngừng công việc cho tới khi có kết quả (BR-12).')
  const t = w.tasks.find((x) => x.id === taskId)
  if (!t) throw new ApiError(404, 'Không tìm thấy công việc.')
  t.done = !t.done
  t.doneAt = t.done ? now() : undefined
  audit(db, user.id, 'WO', w.code, t.done ? `Hoàn thành: ${t.title}` : `Mở lại: ${t.title}`)
}

export function addWoLog(db: Db, user: User, woId: string, text: string) {
  need(user, ['KTV'])
  const w = findWo(db, woId)
  if (w.technicianId !== user.id) throw new ApiError(403, 'Lệnh sửa chữa được giao cho kỹ thuật viên khác.')
  text = clean(text ?? '')
  if (!text) throw new ApiError(422, 'Nhập nội dung nhật ký.')
  w.logs.push({ at: now(), by: user.id, text })
  audit(db, user.id, 'WO', w.code, 'Ghi nhật ký sửa chữa', text)
}

export function finishRepair(db: Db, user: User, id: string, v: number, used: Record<string, number>, note: string) {
  need(user, ['KTV'])
  return onCase(db, user, id, v, 'Hoàn tất sửa chữa, chuyển kiểm tra chất lượng', (c, db) => {
    expectStatus(c, 'IN_REPAIR')
    const w = findWo(db, c.workOrderId)
    if (w.technicianId !== user.id) throw new ApiError(403, 'Lệnh sửa chữa được giao cho kỹ thuật viên khác.')
    if (openChange(c)) throw new ApiError(422, 'Đang chờ xác nhận đổi phương án (BR-12).')
    if (w.tasks.some((t) => !t.done)) throw new ApiError(422, 'Còn công việc chưa hoàn thành (BR-19).')
    if (w.parts.some((p) => p.issued < p.qty)) throw new ApiError(422, 'Chưa nhận đủ linh kiện của phương án hiện hành từ kho.')
    // DEF-PRE-01: chỉ tính phần đã nhận mà chưa dùng, chưa trả và chưa chờ trả (đúng cả ở vòng sửa lại).
    for (const p of w.parts) {
      const remaining = p.issued - p.used - p.returned - p.returnPending
      const u = used[p.partId] ?? remaining
      if (!Number.isInteger(u) || u < 0 || u > remaining) throw new ApiError(422, 'Số linh kiện đã dùng không hợp lệ.')
      p.used += u
      p.returnPending += remaining - u
    }
    w.finishedAt = now()
    if (note.trim()) w.logs.push({ at: now(), by: user.id, text: note })
    return { to: 'TESTING', note }
  })
}
