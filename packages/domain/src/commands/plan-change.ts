// Đổi phương án khi đang sửa (BR-12).
import { PARAMS } from '../model/params'
import { currentPlan, openChange } from '../rules/plan-change'
import type { PlanChange, Quote, User, WarrantyCase } from '../model/types'
import type { Db } from '../data/db'
import { ApiError } from '../model/errors'
import { audit, endPause, expectStatus, findWo, need, newApproval, now, onCase, uid, validatePlan } from './_shared'
import { type QuoteInput, validateQuote } from './quote'
import { releaseWoParts } from './work-order'

// Bảng 6.2 không có bước chuyển riêng cho việc này. Theo RACI: KTV đề xuất, CSKH xét lại điều kiện bảo hành
// và báo giá, quản lý duyệt nếu báo giá bổ sung vượt ngưỡng, khách xác nhận lại (tạm dừng hạn tối đa 5 ngày, PARAM-16).

function needOpenChange(c: WarrantyCase, ...s: PlanChange['status'][]) {
  const ch = openChange(c)
  if (!ch || !s.includes(ch.status)) throw new ApiError(422, 'Không có đề xuất đổi phương án ở bước này. Tải lại để xem trạng thái mới nhất.')
  return ch
}

function applyChange(db: Db, user: User, c: WarrantyCase, ch: PlanChange) {
  const w = findWo(db, c.workOrderId)
  ch.addTasks.forEach((t, i) => w.tasks.push({ id: `${w.id}-pc${ch.no}-${i}`, title: t.title, minutes: t.minutes, done: false }))
  for (const p of ch.addParts) {
    const line = w.parts.find((x) => x.partId === p.partId)
    if (line) line.qty += p.qty
    else w.parts.push({ partId: p.partId, qty: p.qty, reserved: 0, issued: 0, used: 0, returnPending: 0, returned: 0 })
  }
  ch.status = 'DA_AP_DUNG'
  ch.closedAt = now()
  audit(db, user.id, 'WO', w.code, `Áp dụng phương án mới (đề xuất #${ch.no})`, ch.newPlan)
}

export type PlanChangeInput = Pick<PlanChange, 'finding' | 'newPlan' | 'addTasks' | 'addParts' | 'extraLabor'>

export function proposePlanChange(db: Db, user: User, id: string, v: number, d: PlanChangeInput) {
  need(user, ['KTV'])
  return onCase(db, user, id, v, 'Đề xuất đổi phương án sửa chữa', (c, db) => {
    expectStatus(c, 'IN_REPAIR')
    const w = findWo(db, c.workOrderId)
    if (w.technicianId !== user.id) throw new ApiError(403, 'Lệnh sửa chữa được giao cho kỹ thuật viên khác.')
    if (openChange(c)) throw new ApiError(422, 'Đã có đề xuất đổi phương án đang chờ xử lý.')
    if (!d.finding.trim() || !d.newPlan.trim()) throw new ApiError(422, 'Ghi lỗi mới phát hiện và phương án đề xuất.')
    const addTasks = validatePlan(db, { tasks: d.addTasks, parts: d.addParts, labor: d.extraLabor })
    c.planChanges ??= []
    const ch: PlanChange = {
      id: uid('pc'),
      no: c.planChanges.length + 1,
      status: 'CHO_CSKH',
      ...d,
      addTasks,
      oldPlan: currentPlan(c),
      proposedBy: user.id,
      proposedAt: now(),
    }
    c.planChanges.push(ch)
    return { note: `#${ch.no}: ${d.finding}` }
  })
}

export function reviewPlanChange(
  db: Db,
  user: User,
  id: string,
  v: number,
  d: { result: 'MIEN_PHI' | 'CO_PHI' | 'KHONG_DONG_Y'; note: string; quote?: QuoteInput }
) {
  need(user, ['CSKH'])
  if (!['MIEN_PHI', 'CO_PHI', 'KHONG_DONG_Y'].includes(d.result)) throw new ApiError(422, 'Kết quả xét đổi phương án không hợp lệ.')
  const action = {
    MIEN_PHI: 'Chấp nhận đổi phương án, không phát sinh phí',
    CO_PHI: 'Lập báo giá bổ sung cho phương án mới',
    KHONG_DONG_Y: 'Không chấp nhận đổi phương án',
  }[d.result]
  return onCase(db, user, id, v, action, (c, db) => {
    expectStatus(c, 'IN_REPAIR')
    const ch = needOpenChange(c, 'CHO_CSKH')
    if (!d.note.trim()) throw new ApiError(422, 'Ghi căn cứ kết luận (BR-05).')
    Object.assign(ch, { reviewNote: d.note, reviewedBy: user.id, reviewedAt: now() })
    if (d.result === 'KHONG_DONG_Y') {
      Object.assign(ch, { status: 'TU_CHOI', outcome: 'CSKH không chấp nhận, tiếp tục phương án cũ', closedAt: now() })
      return { note: `#${ch.no}: ${d.note}` }
    }
    if (d.result === 'MIEN_PHI') {
      ch.charge = 'MIEN_PHI'
      applyChange(db, user, c, ch)
      ch.outcome = 'Áp dụng, trong phạm vi bảo hành'
      return { note: `#${ch.no}: ${d.note}` }
    }
    const { items, labor, total } = validateQuote(d.quote, 'Báo giá bổ sung')
    const over = total > PARAMS.quoteApprovalThreshold
    const q: Quote = {
      version: c.quotes.length + 1,
      planChangeNo: ch.no,
      items,
      labor,
      total,
      status: over ? 'CHO_DUYET' : 'DA_GUI',
      createdBy: user.id,
      createdAt: now(),
      sentAt: over ? undefined : now(),
    }
    c.quotes.push(q)
    Object.assign(ch, { charge: 'CO_PHI', quoteVersion: q.version })
    if (over) {
      const ap = newApproval(db, user, 'BAO_GIA', {
        caseId: c.id,
        planChangeId: ch.id,
        title: `Báo giá bổ sung ${total.toLocaleString('vi-VN')} đ vượt ngưỡng ${PARAMS.quoteApprovalThreshold.toLocaleString('vi-VN')} đ`,
        detail: `${c.code}, đổi phương án #${ch.no}. ${d.note}`,
      })
      c.pendingApprovalId = ap.id
      ch.status = 'CHO_DUYET'
      return { note: `Báo giá bổ sung v${q.version} chờ quản lý duyệt (BR-07).` }
    }
    ch.status = 'CHO_KHACH'
    c.sla.pauses.push({ reason: 'CHO_XAC_NHAN_GIA', start: now() })
    return { note: `Đã gửi báo giá bổ sung v${q.version} cho khách. Tạm dừng tính hạn tối đa ${PARAMS.pauseQuoteMaxDays} ngày làm việc (PARAM-16).` }
  })
}

export function sendPlanChangeQuote(db: Db, user: User, id: string, v: number) {
  need(user, ['CSKH'])
  return onCase(db, user, id, v, 'Gửi báo giá bổ sung đã duyệt cho khách', (c) => {
    const ch = needOpenChange(c, 'CHO_GUI')
    const q = c.quotes.find((x) => x.version === ch.quoteVersion)
    if (q?.status !== 'DA_DUYET') throw new ApiError(422, 'Báo giá bổ sung chưa được quản lý duyệt.')
    q.status = 'DA_GUI'
    q.sentAt = now()
    ch.status = 'CHO_KHACH'
    c.sla.pauses.push({ reason: 'CHO_XAC_NHAN_GIA', start: now() })
    return { note: `Báo giá v${q.version}. Tạm dừng tính hạn (PARAM-16).` }
  })
}

export function respondPlanChange(
  db: Db,
  user: User,
  id: string,
  v: number,
  d: { accepted: boolean; method: string; note: string; next?: 'TIEP_TUC' | 'TRA_MAY' }
) {
  need(user, ['CSKH'])
  return onCase(db, user, id, v, d.accepted ? 'Khách đồng ý báo giá bổ sung' : 'Khách từ chối báo giá bổ sung', (c, db) => {
    expectStatus(c, 'IN_REPAIR')
    const ch = needOpenChange(c, 'CHO_KHACH')
    if (!d.method) throw new ApiError(422, 'Chọn phương thức khách xác nhận (C08).')
    const q = c.quotes.find((x) => x.version === ch.quoteVersion)!
    Object.assign(q, { status: d.accepted ? 'KHACH_DONG_Y' : 'KHACH_TU_CHOI', confirmMethod: d.method, confirmNote: d.note, respondedAt: now() })
    endPause(c, 'CHO_XAC_NHAN_GIA')
    if (d.accepted) {
      applyChange(db, user, c, ch)
      ch.outcome = `Khách đồng ý báo giá v${q.version}`
      return { note: `${d.method}${d.note ? `. ${d.note}` : ''}` }
    }
    Object.assign(ch, { status: 'TU_CHOI', closedAt: now() })
    if (d.next === 'TRA_MAY') {
      ch.outcome = 'Khách từ chối, dừng sửa và trả thiết bị'
      releaseWoParts(db, user, findWo(db, c.workOrderId))
      endPause(c, 'CHO_LINH_KIEN')
      return { to: 'RETURN_PENDING', note: `${d.method}. Khách không đồng ý chi phí phát sinh, dừng sửa.` }
    }
    ch.outcome = 'Khách từ chối, tiếp tục phương án cũ'
    return { note: `${d.method}. Tiếp tục theo phương án cũ.` }
  })
}
