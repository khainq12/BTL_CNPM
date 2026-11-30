// Bước 4 – Biên bản chẩn đoán (KTV).
import type { Diagnosis, User } from '../model/types'
import type { Db } from '../data/db'
import { ApiError } from '../model/errors'
import { clean, expectStatus, findCase, need, now, onCase, resetConclusion, validatePlan } from './_shared'

export function submitDiagnosis(db: Db, user: User, id: string, v: number, d: Omit<Diagnosis, 'by' | 'at'>) {
  need(user, ['KTV'])
  const updating = findCase(db, id).status === 'ELIGIBILITY_REVIEW'
  return onCase(db, user, id, v, updating ? 'Cập nhật biên bản chẩn đoán' : 'Nộp biên bản chẩn đoán', (c, db) => {
    expectStatus(c, 'DIAGNOSING', 'ELIGIBILITY_REVIEW')
    if (c.diagnosisTechId !== user.id) throw new ApiError(403, 'Phiếu này được giao cho kỹ thuật viên khác.')
    const cause = clean(d.cause ?? '')
    if (!cause) throw new ApiError(422, 'Nhập nguyên nhân lỗi trước khi lưu.')
    if (d.repairable && d.tasks.length === 0) throw new ApiError(422, 'Phương án sửa cần ít nhất 1 công việc.')
    const parts = d.repairable ? d.parts : []
    const tasks = validatePlan(db, { tasks: d.repairable ? d.tasks : [], parts, labor: d.laborEstimate })
    if (c.status === 'ELIGIBILITY_REVIEW') {
      // D7: chưa xác định nguyên nhân thì kiểm tra tiếp và nộp lại, giữ biên bản cũ (BR-06).
      if (c.diagnosis?.causeType !== 'CHUA_XAC_DINH') throw new ApiError(422, 'Chỉ cập nhật biên bản khi chưa xác định nguyên nhân (D7).')
      resetConclusion(c)
      ;(c.diagnosisHistory ??= []).push({ ...c.diagnosis, replacedAt: now() })
    }
    c.diagnosis = { ...d, cause, tasks, parts, by: user.id, at: now() }
    return { to: c.status === 'DIAGNOSING' ? 'ELIGIBILITY_REVIEW' : undefined, note: cause }
  })
}
