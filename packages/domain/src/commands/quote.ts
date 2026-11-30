// Bước 5 – Báo giá: kiểm hợp lệ, gửi khách, ghi phản hồi tại quầy hoặc qua cổng khách hàng. BR-07, 08, 09.
import type { Quote, User } from '../model/types'
import type { Db } from '../data/db'
import { ApiError } from '../model/errors'
import { clean, expectStatus, findCase, need, now, onCase } from './_shared'
import { createWorkOrder } from './work-order'

export type QuoteInput = { items: Quote['items']; labor: number }

// Báo giá hợp lệ (BR-07): không cho số âm, số lượng lẻ hay tổng 0 để lách ngưỡng quản lý duyệt. Trả về báo giá đã làm sạch.
export function validateQuote(q: QuoteInput | undefined, what = 'Báo giá') {
  if (!q || !Array.isArray(q.items)) throw new ApiError(422, `${what} chưa có hạng mục.`)
  const items = q.items.map((i) => ({ ...i, label: clean(String(i.label ?? '')) }))
  if (items.some((i) => !i.label)) throw new ApiError(422, `Hạng mục ${what.toLowerCase()} không được để trống tên (xóa dòng thừa nếu không dùng).`)
  if (items.some((i) => !Number.isSafeInteger(i.qty) || i.qty < 1)) throw new ApiError(422, 'Số lượng mỗi hạng mục phải là số nguyên từ 1 trở lên.')
  if (items.some((i) => !Number.isFinite(i.unitPrice) || i.unitPrice < 0)) throw new ApiError(422, 'Đơn giá không được âm.')
  if (!Number.isFinite(q.labor) || q.labor < 0) throw new ApiError(422, 'Tiền công không được âm.')
  if (items.length + (q.labor > 0 ? 1 : 0) === 0) throw new ApiError(422, `${what} chưa có hạng mục.`)
  const total = items.reduce((s, i) => s + i.qty * i.unitPrice, 0) + q.labor
  if (!Number.isFinite(total) || total <= 0) throw new ApiError(422, `Tổng ${what.toLowerCase()} phải lớn hơn 0.`)
  return { items, labor: q.labor, total }
}

export function sendApprovedQuote(db: Db, user: User, id: string, v: number) {
  need(user, ['CSKH'])
  return onCase(db, user, id, v, 'Gửi báo giá đã duyệt cho khách', (c) => {
    expectStatus(c, 'ELIGIBILITY_REVIEW')
    const q = c.quotes.at(-1)
    if (q?.status !== 'DA_DUYET') throw new ApiError(422, 'Chưa có báo giá đã được quản lý duyệt.')
    q.status = 'DA_GUI'
    q.sentAt = now()
    return { to: 'QUOTED' }
  })
}

export function recordQuoteResponse(db: Db, user: User, id: string, v: number, d: { accepted: boolean; method: string; note: string }) {
  need(user, ['CSKH'])
  return onCase(db, user, id, v, d.accepted ? 'Khách đồng ý báo giá' : 'Khách từ chối báo giá', (c, db) => {
    expectStatus(c, 'QUOTED')
    const q = c.quotes.at(-1)!
    if (!d.method) throw new ApiError(422, 'Chọn phương thức khách xác nhận (C08).')
    q.status = d.accepted ? 'KHACH_DONG_Y' : 'KHACH_TU_CHOI'
    q.confirmMethod = d.method
    q.confirmNote = d.note
    q.respondedAt = now()
    if (!d.accepted) return { to: 'RETURN_PENDING', note: `${d.method}. ${d.note}` }
    return { ...createWorkOrder(db, user, c), note: `Báo giá v${q.version} · ${d.method}` }
  })
}

// Khách đã xác thực bằng mã phiếu + số điện thoại + mã OTP (lớp gọi kiểm OTP). Ghi nhận như CSKH ghi phản hồi,
// phương thức "Cổng khách hàng (OTP)" (C08). Người thao tác ghi là 'khach'.
export function customerRespondQuote(db: Db, caseId: string, accepted: boolean) {
  const c = findCase(db, caseId)
  const actor: User = { id: 'khach', username: 'khach', password: '', name: 'Khách hàng', role: 'CSKH', phone: '', active: true }
  const q = c.quotes.at(-1)
  if (c.status !== 'QUOTED' || q?.status !== 'DA_GUI') throw new ApiError(422, 'Phiếu không có báo giá đang chờ bạn xác nhận.')
  return recordQuoteResponse(db, actor, c.id, c.version, {
    accepted,
    method: 'Cổng khách hàng (OTP)',
    note: accepted ? 'Khách đồng ý trên cổng khách hàng' : 'Khách từ chối trên cổng khách hàng',
  })
}
