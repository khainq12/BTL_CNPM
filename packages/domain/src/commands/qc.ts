// Bước 7 – Kiểm tra chất lượng (QC). BR-20, 21, 22.
import { PARAMS } from '../model/params'
import { QC_CHECKLIST } from '../model/catalog'
import type { Photo, QcItem, User } from '../model/types'
import type { Db } from '../data/db'
import { ApiError } from '../model/errors'
import { expectStatus, findWo, need, newApproval, now, onCase } from './_shared'

export function submitQc(db: Db, user: User, id: string, v: number, items: QcItem[], defect: string, photos: Photo[] = []) {
  need(user, ['QC'])
  return onCase(db, user, id, v, 'Ghi kết quả kiểm tra chất lượng', (c, db) => {
    expectStatus(c, 'TESTING')
    const w = findWo(db, c.workOrderId)
    if (w.technicianId === user.id) throw new ApiError(403, 'Người kiểm tra phải khác người sửa.')
    // QA-DEF-004 (BR-20): phải kiểm đủ các mục bắt buộc theo loại thiết bị; "bắt buộc" lấy từ danh mục, không tin dữ liệu gửi lên.
    const kind = db.devices.find((x) => x.id === c.deviceId)?.kind
    const required = kind ? QC_CHECKLIST[kind].filter((i) => i.mandatory) : []
    if (!items.length || !required.length) throw new ApiError(422, 'Chưa có kết quả kiểm tra. Kiểm theo danh mục của loại thiết bị.')
    if (new Set(items.map((i) => i.label)).size !== items.length) throw new ApiError(422, 'Danh sách kiểm tra có mục bị trùng. Tải lại và kiểm lại.')
    const missing = required.filter((r) => !items.some((i) => i.label === r.label))
    if (missing.length) throw new ApiError(422, `Chưa kiểm mục bắt buộc: ${missing.map((r) => r.label).join(', ')}.`)
    const pass = required.every((r) => items.some((i) => i.label === r.label && i.pass))
    if (!pass && !defect.trim()) throw new ApiError(422, 'Kết quả không đạt phải mô tả lỗi còn tồn tại.')
    // Lưu cờ "bắt buộc" theo danh mục, không theo dữ liệu gửi lên.
    const saved = items.map((i) => ({ ...i, mandatory: required.some((r) => r.label === i.label) }))
    c.qc.push({
      round: c.qc.length + 1,
      items: saved,
      pass,
      defect: pass ? undefined : defect,
      photos: photos.length ? photos : undefined,
      by: user.id,
      at: now(),
    })
    if (pass) {
      c.readyAt = now()
      return { to: 'READY_FOR_DELIVERY', note: `Đạt lần ${c.qc.length}` }
    }
    if (c.reworkCount >= PARAMS.maxRework) {
      const ap = newApproval(db, user, 'XEM_XET_QC', { caseId: c.id, title: `${c.code} không đạt QC sau ${c.reworkCount} lần sửa lại`, detail: defect })
      c.pendingApprovalId = ap.id
      return { to: 'MANAGER_REVIEW', note: defect }
    }
    c.reworkCount += 1
    return { to: 'REWORK', note: `Sửa lại lần ${c.reworkCount}: ${defect}` }
  })
}
