import { beforeEach, describe, expect, it } from 'vitest'
import * as C from '../../src/commands'
import type { Db } from '../../src/data/db'
import { PARAMS } from '../../src/model/params'
import { applicableRules, DECISION_RULES, suggestRule } from '../../src/rules/decision'
import { Flow, intakeInput, newDb, user } from '../support/flow'
import { fails } from '../support/fails'

let db: Db

beforeEach(() => {
  db = newDb()
})

describe('Điều kiện bảo hành và báo giá (FR-02)', () => {
  it('TC-007 | còn hạn, lỗi trong phạm vi: kết luận miễn phí D1, lập lệnh sửa chữa từ biên bản chẩn đoán', () => {
    const f = new Flow(db).toEligibility().free('D1')
    expect(f.case.eligibility).toMatchObject({ decision: 'MIEN_PHI', ruleCode: 'D1', policyCode: 'BH-TC-2026' })
    expect(f.case.status).toBe('READY_TO_REPAIR')
    expect(f.wo.tasks.map((t) => t.title)).toEqual(['Tháo máy, thay IC nguồn', 'Chạy thử'])
  })

  it('TC-008 | hết hạn: sửa có phí, gửi báo giá, chờ khách xác nhận', () => {
    const f = new Flow(db).precheck('HET_HAN').assignDiagnosis().diagnose()
    C.decideEligibility(db, user(db, 'cskh'), f.c.id, f.v, {
      decision: 'CO_PHI',
      ruleCode: 'D3',
      reason: 'Hết hạn bảo hành',
      quote: { items: [{ label: 'IC nguồn', qty: 1, unitPrice: 450_000 }], labor: 200_000 },
    })
    expect(f.case.status).toBe('QUOTED')
    expect(f.case.quotes.at(-1)).toMatchObject({ total: 650_000, status: 'DA_GUI' })
  })

  it('TC-012 | lưu phiên bản chính sách và mã quy tắc của quyết định; bắt buộc ghi lý do (BR-05)', () => {
    const f = new Flow(db).toEligibility()
    fails(() => C.decideEligibility(db, user(db, 'cskh'), f.c.id, f.v, { decision: 'MIEN_PHI', ruleCode: 'D1', reason: '  ' }), 422, /lý do/)
    f.free('D1')
    expect(f.case.eligibility).toMatchObject({ ruleCode: 'D1', policyCode: 'BH-TC-2026', by: 'u-cskh' })
  })

  it('TC-014 | khách từ chối báo giá: chuyển chuẩn bị trả không sửa (EX-10)', () => {
    const f = new Flow(db).precheck('HET_HAN').assignDiagnosis().diagnose()
    C.decideEligibility(db, user(db, 'cskh'), f.c.id, f.v, { decision: 'CO_PHI', ruleCode: 'D3', reason: 'Hết hạn', quote: { items: [], labor: 300_000 } })
    fails(() => C.recordQuoteResponse(db, user(db, 'cskh'), f.c.id, f.v, { accepted: false, method: '', note: '' }), 422, /phương thức/)
    C.recordQuoteResponse(db, user(db, 'cskh'), f.c.id, f.v, { accepted: false, method: 'Gọi điện', note: 'Khách không sửa' })
    expect(f.case.status).toBe('RETURN_PENDING')
    expect(f.case.workOrderId).toBeUndefined()
  })

  it('BR-07 | báo giá vượt 2.000.000 đ phải chờ quản lý duyệt rồi CSKH mới gửi khách', () => {
    const f = new Flow(db).precheck('HET_HAN').assignDiagnosis().diagnose()
    C.decideEligibility(db, user(db, 'cskh'), f.c.id, f.v, {
      decision: 'CO_PHI',
      ruleCode: 'D3',
      reason: 'Hết hạn',
      quote: { items: [{ label: 'Mainboard', qty: 1, unitPrice: PARAMS.quoteApprovalThreshold }], labor: 1 },
    })
    expect(f.case.status).toBe('WAITING_APPROVAL')
    const ap = db.approvals.find((a) => a.id === f.case.pendingApprovalId)!
    fails(() => C.decideApproval(db, user(db, 'cskh'), ap.id, { approve: true, note: '' }), 403)
    C.decideApproval(db, user(db, 'quanly'), ap.id, { approve: true, note: 'Đồng ý' })
    expect(f.case.status).toBe('ELIGIBILITY_REVIEW')
    C.sendApprovedQuote(db, user(db, 'cskh'), f.c.id, f.v)
    expect(f.case.status).toBe('QUOTED')
  })

  it('BR-07 | không lách ngưỡng duyệt bằng số âm, số lượng lẻ hay tổng 0', () => {
    const f = new Flow(db).precheck('HET_HAN').assignDiagnosis().diagnose()
    const bad = [
      { items: [{ label: 'A', qty: 1, unitPrice: -5 }], labor: 0 },
      { items: [{ label: 'A', qty: 0.5, unitPrice: 5_000_000 }], labor: 0 },
      { items: [], labor: 0 },
    ]
    for (const quote of bad)
      fails(() => C.decideEligibility(db, user(db, 'cskh'), f.c.id, f.v, { decision: 'CO_PHI', ruleCode: 'D3', reason: 'x', quote }), 422)
  })

  it('C03 | không kết luận bảo hành trước khi có biên bản chẩn đoán', () => {
    const f = new Flow(db).precheck()
    fails(() => C.decideEligibility(db, user(db, 'cskh'), f.c.id, f.v, { decision: 'MIEN_PHI', ruleCode: 'D1', reason: 'x' }), 422)
  })

  it('TC-011 | dấu hiệu rơi vỡ/vào nước: gợi ý D4 sửa có phí; máy không sửa được chỉ cho kết luận "không sửa" (D10)', () => {
    expect(suggestRule('CON_HAN', 'NUOC_ROI_VO', true)).toBe('D4')
    const f = new Flow(db).toEligibility({ repairable: false, tasks: [] })
    fails(() => C.decideEligibility(db, user(db, 'cskh'), f.c.id, f.v, { decision: 'MIEN_PHI', ruleCode: 'D1', reason: 'x' }), 422, /D10/)
    C.decideEligibility(db, user(db, 'cskh'), f.c.id, f.v, { decision: 'KHONG_SUA', ruleCode: 'D10', reason: 'Không có linh kiện thay thế' })
    expect(f.case.status).toBe('RETURN_PENDING')
  })

  it('TC-009 TC-010 | serial không xác thực / thiếu chứng từ: gợi ý D6 và yêu cầu khách bổ sung (WAITING_INFORMATION)', () => {
    expect(suggestRule('CHUA_DU_THONG_TIN', undefined, true)).toBe('D6')
    const f = new Flow(db).precheck('CHUA_DU_THONG_TIN')
    C.requestInfo(db, user(db, 'cskh'), f.c.id, f.v, 'Gửi ảnh hóa đơn')
    expect(f.case.status).toBe('WAITING_INFORMATION')
    C.infoSupplied(db, user(db, 'cskh'), f.c.id, f.v, 'Đã nhận hóa đơn')
    expect(f.case.status).toBe('PRECHECK')
  })
})

// Mã quy tắc phải khớp dữ liệu phiếu và kết luận phải khớp mã quy tắc (bảng 5.2, BR-05, BR-06).
describe('Đối chiếu bảng quyết định D1–D10 khi kết luận', () => {
  const decide = (f: Flow, decision: 'MIEN_PHI' | 'CO_PHI' | 'NGOAI_LE' | 'KHONG_SUA', ruleCode: string) =>
    C.decideEligibility(db, user(db, 'cskh'), f.c.id, f.v, {
      decision,
      ruleCode,
      reason: 'Kiểm thử',
      quote: decision === 'CO_PHI' ? { items: [], labor: 100_000 } : undefined,
    })

  it.each([
    ['CON_HAN', 'PHAN_CUNG', 'D1', 'MIEN_PHI'],
    ['HET_HAN', 'PHAN_CUNG', 'D3', 'CO_PHI'],
    ['CON_HAN', 'NUOC_ROI_VO', 'D4', 'CO_PHI'],
    ['CON_HAN', 'TU_THAO_LAP', 'D5', 'CO_PHI'],
    ['HET_HAN', 'PHAN_CUNG', 'D8', 'CO_PHI'],
    ['CON_HAN', 'PHAN_MEM', 'D9', 'MIEN_PHI'],
  ] as const)('sơ bộ %s, nguyên nhân %s: %s → %s được chấp nhận', (warranty, causeType, rule, decision) => {
    const f = new Flow(db).precheck(warranty).assignDiagnosis().diagnose({ causeType })
    decide(f, decision, rule)
    expect(f.case.eligibility).toMatchObject({ ruleCode: rule, decision })
  })

  it.each([
    ['hết hạn, vào nước mà kết luận miễn phí theo D1', 'HET_HAN', 'NUOC_ROI_VO', 'MIEN_PHI', 'D1', /không khớp kết quả/],
    ['hết hạn, vào nước mà kết luận miễn phí theo D3', 'HET_HAN', 'NUOC_ROI_VO', 'MIEN_PHI', 'D3', /không khớp quy tắc D3/],
    ['còn hạn nhưng vào nước mà miễn phí theo D4', 'CON_HAN', 'NUOC_ROI_VO', 'MIEN_PHI', 'D4', /không khớp quy tắc D4/],
    ['mã quy tắc không tồn tại', 'CON_HAN', 'PHAN_CUNG', 'MIEN_PHI', 'D99', /không có trong bảng/],
    ['mã quy tắc rỗng', 'CON_HAN', 'PHAN_CUNG', 'MIEN_PHI', '', /không có trong bảng/],
    ['chưa đủ thông tin mà kết luận miễn phí (D6)', 'CHUA_DU_THONG_TIN', 'PHAN_CUNG', 'MIEN_PHI', 'D6', /D6/],
    ['chưa rõ nguyên nhân mà kết luận có phí (D7)', 'CON_HAN', 'CHUA_XAC_DINH', 'CO_PHI', 'D7', /D7/],
    ['không có lần sửa trước mà dùng D2', 'CON_HAN', 'PHAN_CUNG', 'MIEN_PHI', 'D2', /không khớp kết quả/],
  ] as const)('từ chối: %s', (_name, warranty, causeType, decision, rule, msg) => {
    const f = new Flow(db).precheck(warranty).assignDiagnosis().diagnose({ causeType })
    fails(() => decide(f, decision, rule), 422, msg)
    expect(f.case.status).toBe('ELIGIBILITY_REVIEW')
    expect(f.case.workOrderId).toBeUndefined()
  })

  it('ngoại lệ: chỉ được miễn phí sau khi quản lý duyệt; bị từ chối thì không được miễn phí', () => {
    const ask = (approve: boolean) => {
      const f = new Flow(db, intakeInput({ customer: { name: 'A', phone: approve ? '0911000003' : '0911000004' } }))
        .precheck('HET_HAN')
        .assignDiagnosis()
        .diagnose()
      decide(f, 'NGOAI_LE', 'D3')
      const ap = db.approvals.find((a) => a.id === f.case.pendingApprovalId)!
      C.decideApproval(db, user(db, 'quanly'), ap.id, { approve, note: 'Đã xem' })
      return f
    }
    const ok = ask(true)
    decide(ok, 'MIEN_PHI', 'D3')
    expect(ok.case.workOrderId).toBeTruthy()
    const no = ask(false)
    fails(() => decide(no, 'MIEN_PHI', 'D3'), 422, /ngoại lệ/)
  })

  it('D2 | máy sửa xong chưa quá 6 tháng thì được bảo hành sau sửa chữa (PARAM-01); quá 6 tháng thì không', () => {
    const first = new Flow(db).toTesting().qc(true).handover()
    const device = db.devices.find((d) => d.id === first.case.deviceId)!
    const again = () => new Flow(db, intakeInput({ device: { kind: 'laptop', brand: device.brand, model: device.model, serial: device.serial } }))
    const f = again().precheck('HET_HAN').assignDiagnosis().diagnose()
    decide(f, 'MIEN_PHI', 'D2')
    expect(f.case.eligibility).toMatchObject({ ruleCode: 'D2', decision: 'MIEN_PHI' })
    first.case.handover!.at = new Date(Date.now() - 200 * 86400_000).toISOString()
    const g = again().precheck('HET_HAN').assignDiagnosis().diagnose()
    fails(() => decide(g, 'MIEN_PHI', 'D2'), 422, /không khớp/)
  })

  it('D6 | bổ sung kết quả sơ bộ ngay ở bước xét rồi mới kết luận được; kết luận cũ bị xóa', () => {
    const f = new Flow(db).precheck('CHUA_DU_THONG_TIN').assignDiagnosis().diagnose()
    fails(() => C.savePrecheck(db, user(db, 'cskh'), f.c.id, f.v, { warranty: 'CON_HAN', note: ' ' }), 422, /thông tin vừa bổ sung/)
    C.savePrecheck(db, user(db, 'cskh'), f.c.id, f.v, { warranty: 'CON_HAN', note: 'Khách gửi hóa đơn' })
    expect(f.case.status).toBe('ELIGIBILITY_REVIEW')
    decide(f, 'MIEN_PHI', 'D1')
    expect(f.case.workOrderId).toBeTruthy()
  })

  it('D7 TC-028 | chưa rõ nguyên nhân thì KTV kiểm tra tiếp, nộp lại biên bản; biên bản cũ được giữ', () => {
    const f = new Flow(db).precheck().assignDiagnosis().diagnose({ causeType: 'CHUA_XAC_DINH', cause: 'Chưa rõ' })
    expect(suggestRule('CON_HAN', 'CHUA_XAC_DINH', true)).toBe('D7')
    fails(() => f.diagnose({ cause: 'x' }, 'ktv.binh'), 403)
    f.diagnose({ cause: 'Hỏng IC nguồn' })
    expect(f.case.diagnosis).toMatchObject({ cause: 'Hỏng IC nguồn', causeType: 'PHAN_CUNG' })
    expect(f.case.diagnosisHistory).toHaveLength(1)
    expect(f.case.diagnosisHistory![0]).toMatchObject({ cause: 'Chưa rõ', by: 'u-ktv1', replacedAt: expect.any(String) })
    fails(() => f.diagnose({ cause: 'sửa lần nữa' }), 422, /chưa xác định/)
    decide(f, 'MIEN_PHI', 'D1')
  })

  it('bảng quyết định có đủ 10 mã, mỗi mã đều dùng được trong ít nhất một tình huống', () => {
    const seen = new Set<string>()
    for (const warranty of ['CON_HAN', 'HET_HAN', 'CHUA_DU_THONG_TIN'] as const)
      for (const cause of ['PHAN_CUNG', 'PHAN_MEM', 'NUOC_ROI_VO', 'TU_THAO_LAP', 'CHUA_XAC_DINH'] as const)
        for (const repairable of [true, false])
          for (const afterRepair of [true, false]) applicableRules({ warranty, cause, repairable, afterRepair }).forEach((r) => seen.add(r))
    expect([...seen].sort()).toEqual(DECISION_RULES.map((r) => r.code).sort())
  })
})
