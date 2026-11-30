// Kho chung: nhập kho, đề nghị mua, đề nghị điều chỉnh tồn (KHO). BR-17, BR-18.
import { purchaseOpenQty } from '../rules/parts'
import type { User } from '../model/types'
import type { Db } from '../data/db'
import { ApiError } from '../model/errors'
import { audit, clean, need, newApproval, now, uid } from './_shared'

export function stockIn(db: Db, user: User, partId: string, qty: number, note: string, forPurchase = true) {
  need(user, ['KHO'])
  if (!Number.isSafeInteger(qty) || qty < 1) throw new ApiError(422, 'Số lượng nhập phải là số nguyên lớn hơn 0.')
  const part = db.parts.find((x) => x.id === partId)
  if (!part) throw new ApiError(404, 'Không tìm thấy linh kiện.')
  part.onHand += qty
  // Hàng về theo đề nghị mua đã duyệt: ghi nhận cho đề nghị cũ trước (BR-17), để biết lệnh nào còn chờ hàng.
  // Kho bỏ chọn khi hàng nhập không phải từ đề nghị mua (ví dụ nhà cung cấp đổi bảo hành).
  const credited: string[] = []
  if (forPurchase) {
    let left = qty
    const open = db.approvals
      .filter((a) => a.type === 'MUA_LINH_KIEN' && a.partId === partId && a.status === 'DA_DUYET' && purchaseOpenQty(a) > 0)
      .sort((a, b) => a.requestedAt.localeCompare(b.requestedAt))
    for (const a of open) {
      if (left <= 0) break
      const take = Math.min(left, purchaseOpenQty(a))
      a.received = (a.received ?? 0) + take
      left -= take
      credited.push(`${a.title} × ${take}`)
    }
  }
  db.stockMoves.unshift({ id: uid('s'), at: now(), by: user.id, type: 'NHAP', partId, qty, note })
  audit(
    db,
    user.id,
    'KHO',
    part.sku,
    `Nhập kho ${qty} ${part.unit}`,
    [note, credited.length ? `Theo đề nghị: ${credited.join('; ')}` : ''].filter(Boolean).join(' · ')
  )
}

export function requestPurchase(db: Db, user: User, partId: string, qty: number, reason: string) {
  need(user, ['KHO'])
  const part = db.parts.find((x) => x.id === partId)
  if (!part) throw new ApiError(404, 'Không tìm thấy linh kiện.')
  if (!Number.isSafeInteger(qty) || qty < 1) throw new ApiError(422, 'Số lượng đề nghị mua phải là số nguyên từ 1 trở lên.')
  if (!clean(reason ?? '')) throw new ApiError(422, 'Ghi lý do đề nghị mua.')
  newApproval(db, user, 'MUA_LINH_KIEN', { partId, qty, title: `Đề nghị mua ${qty} ${part.unit} ${part.name}`, detail: reason })
  audit(db, user.id, 'KHO', part.sku, 'Gửi đề nghị mua linh kiện', reason)
}

export function requestAdjust(db: Db, user: User, partId: string, counted: number, reason: string) {
  need(user, ['KHO'])
  if (!reason.trim()) throw new ApiError(422, 'Ghi nguyên nhân chênh lệch (BR-18).')
  const part = db.parts.find((x) => x.id === partId)
  if (!part) throw new ApiError(404, 'Không tìm thấy linh kiện.')
  if (!Number.isSafeInteger(counted) || counted < 0) throw new ApiError(422, 'Số đếm thực tế phải là số nguyên không âm.')
  newApproval(db, user, 'DIEU_CHINH_KHO', { partId, qty: counted, title: `Điều chỉnh tồn ${part.name}: ${part.onHand} → ${counted}`, detail: reason })
  audit(db, user.id, 'KHO', part.sku, 'Gửi đề nghị điều chỉnh tồn kho', reason)
}
