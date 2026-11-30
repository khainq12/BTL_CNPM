// Quản lý phê duyệt 6 loại đề nghị (QL).
import type { CaseStatus, User } from '../model/types'
import type { Db } from '../data/db'
import { ApiError } from '../model/errors'
import { audit, findCase, findWo, need, now, setStatus, uid } from './_shared'
import { releaseWoParts } from './work-order'

export function decideApproval(db: Db, user: User, approvalId: string, d: { approve: boolean; note: string; option?: 'SUA_TIEP' | 'TRA_MAY' }) {
  need(user, ['QL'])
  const ap = db.approvals.find((a) => a.id === approvalId)
  if (!ap) throw new ApiError(404, 'Không tìm thấy đề nghị.')
  if (ap.status !== 'CHO_DUYET') throw new ApiError(409, 'Đề nghị này đã được xử lý.')
  if (!d.approve && !d.note.trim()) throw new ApiError(422, 'Ghi lý do khi từ chối.')
  if (ap.type === 'XEM_XET_QC' && !d.option) throw new ApiError(422, 'Chọn phương án tiếp theo.')
  if (ap.type === 'DIEU_CHINH_KHO' && d.approve) {
    const p = db.parts.find((x) => x.id === ap.partId)
    if (p && (ap.qty ?? p.onHand) < p.reserved)
      throw new ApiError(422, `Không điều chỉnh được: ${p.name} đang giữ ${p.reserved} cho lệnh sửa chữa, nhiều hơn số đếm thực tế.`)
  }
  ap.status = d.approve ? 'DA_DUYET' : 'TU_CHOI'
  ap.decidedBy = user.id
  ap.decidedAt = now()
  ap.decisionNote = d.note
  ap.decisionOption = d.option

  const c = ap.caseId ? findCase(db, ap.caseId) : undefined
  const move = (to: CaseStatus | undefined, action: string) => {
    if (!c) return
    const from = c.status
    if (to) setStatus(c, to)
    c.version += 1
    c.pendingApprovalId = undefined
    c.events.push({ at: now(), by: user.id, action, from: to ? from : undefined, to, note: d.note })
  }

  switch (ap.type) {
    case 'BAO_GIA': {
      const q = c!.quotes.at(-1)!
      q.status = d.approve ? 'DA_DUYET' : 'TU_CHOI_DUYET'
      const ch = ap.planChangeId ? c!.planChanges?.find((x) => x.id === ap.planChangeId) : undefined
      if (ch) {
        // Báo giá bổ sung khi đổi phương án: phiếu vẫn đang sửa, chỉ đề xuất chuyển bước.
        ch.status = d.approve ? 'CHO_GUI' : 'CHO_CSKH'
        move(undefined, d.approve ? `Quản lý duyệt báo giá bổ sung v${q.version}` : `Quản lý từ chối báo giá bổ sung v${q.version}`)
      } else move('ELIGIBILITY_REVIEW', d.approve ? 'Quản lý duyệt báo giá' : 'Quản lý từ chối báo giá')
      break
    }
    case 'NGOAI_LE_BH':
      c!.eligibility = c!.eligibility && { ...c!.eligibility, exceptionApproved: d.approve }
      move('ELIGIBILITY_REVIEW', d.approve ? 'Quản lý duyệt ngoại lệ bảo hành' : 'Quản lý từ chối ngoại lệ')
      break
    case 'HUY_HO_SO':
      move(d.approve ? 'CANCELLED' : undefined, d.approve ? 'Quản lý duyệt hủy phiếu' : 'Quản lý từ chối hủy phiếu')
      if (d.approve) c!.cancelReason = ap.detail
      break
    case 'XEM_XET_QC':
      move(
        d.option === 'SUA_TIEP' ? 'IN_REPAIR' : 'RETURN_PENDING',
        d.option === 'SUA_TIEP' ? 'Quản lý duyệt sửa tiếp' : 'Quản lý duyệt dừng sửa, trả thiết bị'
      )
      if (d.option === 'TRA_MAY') releaseWoParts(db, user, findWo(db, c!.workOrderId))
      if (d.option === 'SUA_TIEP') {
        const w = findWo(db, c!.workOrderId)
        w.tasks.push({ id: `${w.id}-mr${Date.now()}`, title: `Xử lý theo chỉ đạo quản lý: ${d.note || 'xem lịch sử phiếu'}`, minutes: 60, done: false })
      }
      break
    case 'DIEU_CHINH_KHO':
      if (d.approve) {
        const p = db.parts.find((x) => x.id === ap.partId)!
        db.stockMoves.unshift({ id: uid('s'), at: now(), by: user.id, type: 'DIEU_CHINH', partId: p.id, qty: (ap.qty ?? p.onHand) - p.onHand, note: ap.detail })
        p.onHand = ap.qty ?? p.onHand
      }
      break
    case 'MUA_LINH_KIEN':
      // Không cần sửa lệnh: số đang chờ mua tính từ chính các đề nghị (domain/parts.ts). Bị từ chối thì phần đó
      // thành "chưa đề nghị" và kho báo thiếu lại được.
      break
  }
  audit(db, user.id, 'PHE_DUYET', ap.title, d.approve ? 'Duyệt' : 'Từ chối', d.note)
}
