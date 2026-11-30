// Bước 6 – Kho xử lý linh kiện của lệnh sửa chữa (KHO). BR-14, 15, 16, 17.
import { availableQty, missingQty, toOrderQty } from '../rules/parts'
import { openPause } from '../rules/sla'
import type { User, WorkOrder } from '../model/types'
import type { Db } from '../data/db'
import { ApiError } from '../model/errors'
import { endPause, nameOf, need, newApproval, now, onWo, uid } from './_shared'

function allReserved(w: WorkOrder) {
  return w.parts.every((p) => missingQty(p) === 0)
}

export function reserveParts(db: Db, user: User, woId: string) {
  need(user, ['KHO'])
  return onWo(db, user, woId, 'Giữ linh kiện cho lệnh sửa chữa', (w, c, db) => {
    if (!['WO_CREATED', 'WAITING_PARTS', 'READY_TO_REPAIR', 'ASSIGNED', 'IN_REPAIR', 'REWORK'].includes(c.status))
      throw new ApiError(422, 'Phiếu không ở bước chuẩn bị linh kiện.')
    const notes: string[] = []
    for (const line of w.parts) {
      const missing = missingQty(line)
      if (missing <= 0) continue
      const take = Math.min(missing, availableQty(db, line.partId)) // BR-14: không giữ vượt số lượng khả dụng
      if (take <= 0) continue
      const part = db.parts.find((x) => x.id === line.partId)!
      part.reserved += take
      line.reserved += take
      db.stockMoves.unshift({ id: uid('s'), at: now(), by: user.id, type: 'GIU', partId: line.partId, qty: take, woCode: w.code })
      notes.push(`${part.name} × ${take}`)
    }
    if (!notes.length) {
      const missing = w.parts.filter((l) => missingQty(l) > 0)
      throw new ApiError(
        422,
        !missing.length
          ? 'Lệnh sửa chữa đã giữ đủ linh kiện.'
          : missing.every((l) => toOrderQty(db, w, l) === 0)
            ? 'Chưa có hàng để giữ. Phần thiếu đã có đề nghị mua, chờ hàng về rồi giữ.'
            : 'Không còn linh kiện khả dụng để giữ. Dùng "Báo thiếu linh kiện".'
      )
    }
    if (allReserved(w) && (c.status === 'WO_CREATED' || c.status === 'WAITING_PARTS')) {
      endPause(c, 'CHO_LINH_KIEN')
      return { to: 'READY_TO_REPAIR', note: `Đã giữ: ${notes.join(', ')}` }
    }
    // Linh kiện bổ sung khi đổi phương án đã về đủ: thôi tạm dừng, phiếu vẫn đang sửa.
    if (allReserved(w) && c.status === 'IN_REPAIR') endPause(c, 'CHO_LINH_KIEN')
    return { note: `Đã giữ: ${notes.join(', ')}` }
  })
}

export function markShortage(db: Db, user: User, woId: string, note: string) {
  need(user, ['KHO'])
  return onWo(db, user, woId, 'Báo thiếu linh kiện', (w, c, db) => {
    // Báo thiếu được khi: chuẩn bị linh kiện; đang chờ linh kiện mà cần mua thêm (đề nghị cũ bị từ chối, hoặc hàng về
    // đã giữ cho lệnh khác); đang sửa mà đổi phương án thêm linh kiện (BR-12, phiếu giữ nguyên "Đang sửa").
    if (!['WO_CREATED', 'WAITING_PARTS', 'IN_REPAIR'].includes(c.status))
      throw new ApiError(422, 'Chỉ báo thiếu khi lệnh sửa chữa đang chuẩn bị linh kiện, đang chờ linh kiện hoặc đang sửa.')
    // Chỉ đề nghị mua phần không có sẵn trong kho và chưa có đề nghị mua đang chờ. Tính hết trước khi tạo đề nghị.
    const short = w.parts.map((l) => ({ l, qty: toOrderQty(db, w, l) })).filter((x) => x.qty > 0)
    if (!short.length) {
      const missing = w.parts.filter((l) => missingQty(l) > 0)
      throw new ApiError(
        422,
        !missing.length
          ? 'Lệnh sửa chữa đã đủ linh kiện.'
          : missing.some((l) => availableQty(db, l.partId) > 0)
            ? 'Kho còn hàng cho phần thiếu. Dùng "Giữ linh kiện khả dụng".'
            : 'Đã gửi đề nghị mua đủ phần thiếu, đang chờ linh kiện về.'
      )
    }
    for (const { l, qty } of short) {
      const part = db.parts.find((x) => x.id === l.partId)!
      newApproval(db, user, 'MUA_LINH_KIEN', {
        partId: l.partId,
        qty,
        woId: w.id,
        title: `Đề nghị mua ${part.name}`,
        detail: `${w.code} thiếu ${qty} ${part.unit}. ${note}`,
      })
    }
    // Đang chờ sẵn thì không mở thêm khoảng tạm dừng: báo thiếu lại không kéo dài giới hạn 3 ngày (PARAM-17).
    if (!openPause(c, 'CHO_LINH_KIEN')) c.sla.pauses.push({ reason: 'CHO_LINH_KIEN', start: now() })
    return { to: c.status === 'WO_CREATED' ? 'WAITING_PARTS' : undefined, note: note || 'Thiếu linh kiện bắt buộc, đã gửi đề nghị mua.' }
  })
}

export function issueParts(db: Db, user: User, woId: string) {
  need(user, ['KHO'])
  return onWo(db, user, woId, 'Cấp phát linh kiện cho kỹ thuật viên', (w, _c, db) => {
    if (!w.technicianId) throw new ApiError(422, 'Lệnh sửa chữa chưa có kỹ thuật viên nhận linh kiện.')
    const notes: string[] = []
    for (const line of w.parts) {
      if (line.reserved <= 0) continue
      const part = db.parts.find((x) => x.id === line.partId)!
      part.reserved -= line.reserved
      part.onHand -= line.reserved
      db.stockMoves.unshift({
        id: uid('s'),
        at: now(),
        by: user.id,
        type: 'XUAT',
        partId: line.partId,
        qty: line.reserved,
        woCode: w.code,
        note: w.technicianId ? `Giao ${nameOf(db, w.technicianId)}` : undefined,
      })
      notes.push(`${part.name} × ${line.reserved}`)
      line.issued += line.reserved
      line.reserved = 0
    }
    if (!notes.length) throw new ApiError(422, 'Chưa có linh kiện đã giữ để cấp phát.')
    return { note: `Đã cấp phát (BR-15): ${notes.join(', ')}` }
  })
}

export function confirmPartReturn(db: Db, user: User, woId: string, partId: string) {
  need(user, ['KHO'])
  return onWo(db, user, woId, 'Nhận lại linh kiện chưa dùng', (w, _c, db) => {
    const line = w.parts.find((p) => p.partId === partId)
    if (!line || line.returnPending <= 0) throw new ApiError(422, 'Không có linh kiện chờ trả.')
    const part = db.parts.find((x) => x.id === partId)!
    part.onHand += line.returnPending
    db.stockMoves.unshift({ id: uid('s'), at: now(), by: user.id, type: 'TRA', partId, qty: line.returnPending, woCode: w.code })
    const note = `${part.name} × ${line.returnPending} (BR-16)`
    line.returned += line.returnPending
    line.returnPending = 0
    return { note }
  })
}
