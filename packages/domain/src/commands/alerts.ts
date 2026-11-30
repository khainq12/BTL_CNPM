// Cảnh báo chậm trễ: hệ thống sinh và tự đóng; điều phối viên, quản lý, CSKH ghi kết quả xử lý (BR-25).
import { ALERT_LABEL, alertActions, canSeeAlert, closeReason, currentAlerts } from '../rules/alerts'
import type { Alert, User } from '../model/types'
import { OPEN_STATUSES } from '../model/statuses'
import type { Db } from '../data/db'
import { ApiError } from '../model/errors'
import { audit, clean, uid } from './_shared'

const SYSTEM = 'he-thong'

// Chạy định kỳ. Sinh cảnh báo mới và đóng cảnh báo không còn đúng. Không đụng vào phiếu nên không làm tăng version của phiếu.
export function scanAlerts(db: Db, now = Date.now()) {
  const at = new Date(now).toISOString()
  const byKey = new Map(db.alerts.map((a) => [a.key, a]))
  const live = new Set<string>()
  let created = 0
  let closed = 0
  for (const c of db.cases.filter((x) => OPEN_STATUSES.includes(x.status))) {
    for (const d of currentAlerts(c, now)) {
      live.add(d.key)
      if (byKey.has(d.key)) continue
      const { key, kind, detail, dueAt } = d
      const a: Alert = { id: uid('cb'), key, kind, caseId: c.id, status: 'MOI', raisedAt: at, detail, dueAt, log: [] }
      db.alerts.unshift(a)
      byKey.set(key, a)
      created += 1
    }
  }
  for (const a of db.alerts) {
    if (a.status === 'DA_XU_LY' || live.has(a.key)) continue
    const text = closeReason(
      db.cases.find((c) => c.id === a.caseId),
      a.kind,
      now
    )
    Object.assign(a, { status: 'DA_XU_LY', result: text, autoClosed: true })
    a.log.push({ at, by: SYSTEM, status: 'DA_XU_LY', text })
    closed += 1
  }
  return { created, closed }
}

function act(db: Db, user: User, id: string, action: 'XU_LY' | 'CHUYEN_QUAN_LY', text: string) {
  const a = db.alerts.find((x) => x.id === id)
  if (!a) throw new ApiError(404, 'Không tìm thấy cảnh báo.')
  if (!canSeeAlert(user, a)) throw new ApiError(403, 'Tài khoản của bạn không có quyền xử lý cảnh báo này.')
  if (a.status === 'DA_XU_LY') throw new ApiError(409, 'Cảnh báo đã được xử lý hoặc đã tự đóng. Tải lại để xem kết quả.')
  if (!alertActions(user, a).includes(action))
    throw new ApiError(
      403,
      a.status === 'CHUYEN_QUAN_LY' ? 'Cảnh báo đã chuyển quản lý, chỉ quản lý xử lý được.' : 'Vai trò của bạn không thực hiện được thao tác này.'
    )
  const note = clean(text ?? '')
  if (!note) throw new ApiError(422, action === 'XU_LY' ? 'Ghi kết quả xử lý (BR-25).' : 'Ghi lý do chuyển quản lý.')
  a.status = action === 'XU_LY' ? 'DA_XU_LY' : 'CHUYEN_QUAN_LY'
  if (action === 'XU_LY') a.result = note
  a.log.push({ at: new Date().toISOString(), by: user.id, status: a.status, text: note })
  const code = db.cases.find((c) => c.id === a.caseId)?.code ?? a.caseId
  audit(db, user.id, 'PHIEU', code, action === 'XU_LY' ? `Xử lý cảnh báo: ${ALERT_LABEL[a.kind]}` : `Chuyển quản lý cảnh báo: ${ALERT_LABEL[a.kind]}`, note)
  return a
}

export const handleAlert = (db: Db, user: User, id: string, result: string) => act(db, user, id, 'XU_LY', result)
export const escalateAlert = (db: Db, user: User, id: string, reason: string) => act(db, user, id, 'CHUYEN_QUAN_LY', reason)
