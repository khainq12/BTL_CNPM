// Bước 5 – Kết luận điều kiện bảo hành theo bảng D1–D10 (CSKH). BR-05, 06, 07.
import { PARAMS } from '../model/params'
import { allowedDecisions, applicableRules, DECISION_RULES, ruleFacts } from '../rules/decision'
import type { EligibilityDecision, Quote, User } from '../model/types'
import type { Db } from '../data/db'
import { ApiError } from '../model/errors'
import { type QuoteInput, validateQuote } from './quote'
import { expectStatus, need, newApproval, now, onCase } from './_shared'
import { createWorkOrder } from './work-order'

export function decideEligibility(
  db: Db,
  user: User,
  id: string,
  v: number,
  d: { decision: EligibilityDecision; ruleCode: string; reason: string; quote?: QuoteInput }
) {
  need(user, ['CSKH'])
  return onCase(db, user, id, v, 'Kết luận điều kiện bảo hành', (c, db) => {
    expectStatus(c, 'ELIGIBILITY_REVIEW')
    if (!c.diagnosis) throw new ApiError(422, 'Chưa có biên bản chẩn đoán. Không kết luận bảo hành khi chưa rõ nguyên nhân lỗi (C03).')
    if (!d.reason.trim()) throw new ApiError(422, 'Ghi lý do kết luận (BR-05).')
    const exceptionApproved = c.eligibility?.exceptionApproved
    // Mã quy tắc phải có trong bảng D1–D10, khớp dữ liệu phiếu, và kết luận phải khớp mã quy tắc (BR-05, BR-06, DEF-PRE-02).
    const rules = applicableRules(ruleFacts(db.cases, c))
    if (!DECISION_RULES.some((r) => r.code === d.ruleCode)) throw new ApiError(422, 'Mã quy tắc không có trong bảng quyết định D1–D10.')
    if (!c.diagnosis.repairable && d.decision !== 'KHONG_SUA')
      throw new ApiError(422, 'Kỹ thuật viên kết luận không sửa được (D10): chỉ chọn "Không sửa, trả thiết bị".')
    if (!rules.includes(d.ruleCode))
      throw new ApiError(422, `Quy tắc ${d.ruleCode} không khớp kết quả kiểm tra sơ bộ và chẩn đoán của phiếu. Quy tắc phù hợp: ${rules.join(', ')}.`)
    if (!allowedDecisions(c.diagnosis.repairable, exceptionApproved, d.ruleCode).includes(d.decision))
      throw new ApiError(
        422,
        exceptionApproved !== undefined
          ? 'Kết luận này không áp dụng được sau kết quả xét ngoại lệ của quản lý.'
          : d.ruleCode === 'D6'
            ? 'Chưa đủ thông tin (D6): bổ sung kết quả kiểm tra sơ bộ trước khi kết luận.'
            : d.ruleCode === 'D7'
              ? 'Chưa xác định nguyên nhân (D7): kỹ thuật viên kiểm tra tiếp trước khi kết luận.'
              : `Kết luận không khớp quy tắc ${d.ruleCode}. Muốn làm khác bảng quyết định thì gửi đề nghị ngoại lệ.`
      )
    c.eligibility = { decision: d.decision, ruleCode: d.ruleCode, reason: d.reason, policyCode: 'BH-TC-2026', exceptionApproved, by: user.id, at: now() }
    const note = `${d.ruleCode}: ${d.reason}`
    switch (d.decision) {
      case 'MIEN_PHI':
        return { ...createWorkOrder(db, user, c), note }
      case 'KHONG_SUA':
        return { to: 'RETURN_PENDING', note }
      case 'NGOAI_LE': {
        const ap = newApproval(db, user, 'NGOAI_LE_BH', { caseId: c.id, title: `Ngoại lệ bảo hành ${c.code}`, detail: d.reason })
        c.pendingApprovalId = ap.id
        return { to: 'WAITING_APPROVAL', note }
      }
      case 'CO_PHI': {
        const { items, labor, total } = validateQuote(d.quote)
        const over = total > PARAMS.quoteApprovalThreshold
        const q: Quote = {
          version: c.quotes.length + 1,
          items,
          labor,
          total,
          status: over ? 'CHO_DUYET' : 'DA_GUI',
          createdBy: user.id,
          createdAt: now(),
          sentAt: over ? undefined : now(),
        }
        c.quotes.push(q)
        if (over) {
          const ap = newApproval(db, user, 'BAO_GIA', {
            caseId: c.id,
            title: `Báo giá ${total.toLocaleString('vi-VN')} đ vượt ngưỡng ${PARAMS.quoteApprovalThreshold.toLocaleString('vi-VN')} đ`,
            detail: `${c.code}. ${d.reason}`,
          })
          c.pendingApprovalId = ap.id
          return { to: 'WAITING_APPROVAL', note: `${note}. Báo giá v${q.version} chờ quản lý duyệt (BR-07).` }
        }
        return { to: 'QUOTED', note: `${note}. Đã gửi báo giá v${q.version} cho khách.` }
      }
    }
  })
}
