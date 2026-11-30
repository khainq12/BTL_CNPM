// Bước 2 – Kiểm tra sơ bộ (CSKH). BR-04, BR-06.
import type { User, WarrantyCheck } from '../model/types'
import type { Db } from '../data/db'
import { ApiError } from '../model/errors'
import { clean, expectStatus, need, now, onCase, resetConclusion } from './_shared'

export function savePrecheck(db: Db, user: User, id: string, v: number, d: { warranty: WarrantyCheck; note: string }) {
  need(user, ['CSKH'])
  return onCase(db, user, id, v, 'Ghi kết quả kiểm tra sơ bộ', (c) => {
    expectStatus(c, 'RECEIVED', 'PRECHECK', 'ELIGIBILITY_REVIEW')
    if (c.status === 'ELIGIBILITY_REVIEW') {
      // D6: chưa đủ thông tin thì bổ sung kết quả đối chiếu rồi mới kết luận (BR-06).
      if (c.precheck?.warranty !== 'CHUA_DU_THONG_TIN') throw new ApiError(422, 'Chỉ cập nhật kiểm tra sơ bộ khi phiếu chưa đủ thông tin (D6).')
      if (!clean(d.note ?? '')) throw new ApiError(422, 'Ghi thông tin vừa bổ sung.')
      resetConclusion(c)
    }
    c.precheck = { ...d, by: user.id, at: now() }
    return { to: c.status === 'RECEIVED' ? 'PRECHECK' : undefined, note: d.note }
  })
}

export function requestInfo(db: Db, user: User, id: string, v: number, reason: string) {
  need(user, ['CSKH'])
  return onCase(db, user, id, v, 'Yêu cầu khách bổ sung thông tin', (c) => {
    expectStatus(c, 'PRECHECK')
    const text = clean(reason ?? '')
    if (!text) throw new ApiError(422, 'Ghi thông tin khách cần bổ sung.')
    c.infoRequest = text
    return { to: 'WAITING_INFORMATION', note: text }
  })
}

export function infoSupplied(db: Db, user: User, id: string, v: number, note: string) {
  need(user, ['CSKH'])
  return onCase(db, user, id, v, 'Khách đã bổ sung thông tin', (c) => {
    expectStatus(c, 'WAITING_INFORMATION')
    c.infoRequest = undefined
    return { to: 'PRECHECK', note }
  })
}
