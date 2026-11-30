// Khiếu nại sau bàn giao (CSKH, QL).
import type { User } from '../model/types'
import type { Db } from '../data/db'
import { ApiError } from '../model/errors'
import { audit, findCase, need, now, uid } from './_shared'

export function createComplaint(db: Db, user: User, caseId: string, content: string) {
  need(user, ['CSKH'])
  if (!content.trim()) throw new ApiError(422, 'Nhập nội dung khiếu nại.')
  findCase(db, caseId)
  db.counters.complaint += 1
  const code = `KN-${String(db.counters.complaint).padStart(4, '0')}`
  db.complaints.unshift({ id: uid('q'), code, caseId, content, status: 'MOI', createdBy: user.id, createdAt: now(), updatedAt: now() })
  audit(db, user.id, 'KHIEU_NAI', code, 'Tiếp nhận khiếu nại', content)
}

export function updateComplaint(db: Db, user: User, id: string, status: 'DANG_XU_LY' | 'CHUYEN_QUAN_LY' | 'DA_GIAI_QUYET', resolution: string) {
  need(user, ['CSKH', 'QL'])
  const q = db.complaints.find((x) => x.id === id)
  if (!q) throw new ApiError(404, 'Không tìm thấy khiếu nại.')
  if (status === 'DA_GIAI_QUYET' && !resolution.trim()) throw new ApiError(422, 'Ghi kết quả giải quyết.')
  if (status === 'CHUYEN_QUAN_LY' && user.role !== 'CSKH') throw new ApiError(403, 'Chỉ CSKH chuyển khiếu nại lên quản lý.')
  q.status = status
  if (status === 'DA_GIAI_QUYET') q.resolution = resolution.trim()
  q.log = [...(q.log ?? []), { at: now(), by: user.id, status, text: resolution.trim() }]
  q.updatedAt = now()
  audit(db, user.id, 'KHIEU_NAI', q.code, `Cập nhật: ${status}`, resolution)
}
