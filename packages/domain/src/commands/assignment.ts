// Bước 3 và 6 – Điều phối giao kỹ thuật viên chẩn đoán / sửa chữa (DP). BR-10, BR-11.
import type { User } from '../model/types'
import type { Db } from '../data/db'
import { ApiError } from '../model/errors'
import { expectStatus, findWo, nameOf, need, now, onCase } from './_shared'

export function assignDiagnosis(db: Db, user: User, id: string, v: number, techId: string, reason?: string) {
  need(user, ['DP'])
  return onCase(db, user, id, v, reason ? 'Đổi kỹ thuật viên chẩn đoán' : 'Phân công chẩn đoán', (c, db) => {
    expectStatus(c, 'PRECHECK', 'DIAGNOSING')
    if (!c.precheck) throw new ApiError(422, 'CSKH chưa ghi kết quả kiểm tra sơ bộ.')
    if (c.status === 'DIAGNOSING' && !reason?.trim()) throw new ApiError(422, 'Đổi người phụ trách phải ghi lý do (BR-11).')
    const tech = db.users.find((u) => u.id === techId && u.role === 'KTV' && u.active)
    if (!tech) throw new ApiError(422, 'Kỹ thuật viên không hợp lệ.')
    const old = c.diagnosisTechId
    c.diagnosisTechId = techId
    return { to: c.status === 'PRECHECK' ? 'DIAGNOSING' : undefined, note: reason ? `${nameOf(db, old)} → ${tech.name}: ${reason}` : `Giao ${tech.name}` }
  })
}

export function assignRepair(db: Db, user: User, caseId: string, v: number, techId: string, reason?: string) {
  need(user, ['DP'])
  return onCase(db, user, caseId, v, reason ? 'Đổi kỹ thuật viên sửa chữa' : 'Phân công sửa chữa', (c, db) => {
    expectStatus(c, 'READY_TO_REPAIR', 'ASSIGNED', 'IN_REPAIR', 'REWORK')
    const w = findWo(db, c.workOrderId)
    const tech = db.users.find((u) => u.id === techId && u.role === 'KTV' && u.active)
    if (!tech) throw new ApiError(422, 'Kỹ thuật viên không hợp lệ.')
    if (w.technicianId && !reason?.trim()) throw new ApiError(422, 'Đổi người phụ trách phải ghi lý do (BR-11).')
    w.assignHistory.push({ from: w.technicianId, to: techId, reason, by: user.id, at: now() })
    const old = w.technicianId
    w.technicianId = techId
    return {
      to: c.status === 'READY_TO_REPAIR' ? 'ASSIGNED' : undefined,
      note: old ? `${nameOf(db, old)} → ${tech.name}: ${reason}` : `Giao ${tech.name} (${w.code})`,
    }
  })
}
