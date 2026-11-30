// Bước 8 – Bàn giao (TN) và kết luận trả không sửa (CSKH). BR-23, BR-24.
import type { Handover, User } from '../model/types'
import type { Db } from '../data/db'
import { ApiError } from '../model/errors'
import { clean, expectStatus, need, now, onCase } from './_shared'

export function confirmReturn(db: Db, user: User, id: string, v: number, d: { text: string; feeAgreed: boolean }) {
  need(user, ['CSKH'])
  return onCase(db, user, id, v, 'Kết luận trả thiết bị không sửa', (c) => {
    expectStatus(c, 'RETURN_PENDING')
    if (!d.text.trim()) throw new ApiError(422, 'Ghi kết luận không sửa (BR-23).')
    c.returnConclusion = { ...d, by: user.id, at: now() }
    c.readyAt = now()
    return { to: 'READY_FOR_DELIVERY', note: d.text }
  })
}

export function handover(db: Db, user: User, id: string, v: number, d: Omit<Handover, 'by' | 'at' | 'withoutRepair'>) {
  need(user, ['TN'])
  return onCase(db, user, id, v, 'Bàn giao thiết bị', (c) => {
    expectStatus(c, 'READY_FOR_DELIVERY')
    const withoutRepair = !!c.returnConclusion && !c.qc.some((q) => q.pass)
    if (!withoutRepair && !c.qc.at(-1)?.pass) throw new ApiError(422, 'Kết quả kiểm tra chất lượng mới nhất chưa đạt (BR-23).')
    if (!d.accessoriesOk || !d.conditionOk || !d.signed) throw new ApiError(422, 'Cần đối chiếu phụ kiện, tình trạng và có xác nhận của người nhận (BR-24).')
    // DEF-PRE-05: kiểm đúng các mục bắt buộc của form bàn giao (SĐT người nhận không bắt buộc).
    const recipientName = clean(d.recipientName ?? '')
    if (!recipientName) throw new ApiError(422, 'Nhập tên người nhận.')
    const idNote = clean(d.idNote ?? '')
    if (!idNote) throw new ApiError(422, 'Ghi cách xác thực người nhận.')
    if (d.relation !== 'CHINH_CHU' && d.relation !== 'NHAN_HO') throw new ApiError(422, 'Chọn người nhận là chính chủ hay nhận hộ.')
    if (!Number.isFinite(d.inspectionFee) || d.inspectionFee < 0) throw new ApiError(422, 'Phí kiểm tra không hợp lệ.')
    c.handover = { ...d, recipientName, idNote, recipientPhone: clean(d.recipientPhone ?? ''), withoutRepair, by: user.id, at: now() }
    return { to: 'COMPLETED', note: `Người nhận: ${recipientName} (${d.relation === 'CHINH_CHU' ? 'chính chủ' : 'nhận hộ'})` }
  })
}
