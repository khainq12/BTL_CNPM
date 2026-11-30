import { beforeEach, describe, expect, it } from 'vitest'
import * as C from '../../src/commands'
import type { Db } from '../../src/data/db'
import { PARAMS } from '../../src/model/params'
import { TRANSITIONS } from '../../src/model/statuses'
import { Flow, newDb, user } from '../support/flow'
import { fails } from '../support/fails'

let db: Db

beforeEach(() => {
  db = newDb()
})

describe('Kiểm tra chất lượng và bàn giao (FR-05)', () => {
  it('TC-029 | QC đạt khi đủ các mục bắt buộc theo loại thiết bị', () => {
    const f = new Flow(db).toTesting().qc(true)
    expect(f.case.status).toBe('READY_FOR_DELIVERY')
    expect(f.case.qc[0]).toMatchObject({ round: 1, pass: true, by: 'u-qc' })
  })

  it('TC-029 | checklist rỗng/thiếu mục bắt buộc/trùng mục thì từ chối (QA-DEF-004, BR-20)', () => {
    const f = new Flow(db).toTesting()
    fails(() => C.submitQc(db, user(db, 'qc'), f.c.id, f.v, [], ''), 422)
    fails(
      () => C.submitQc(db, user(db, 'qc'), f.c.id, f.v, [{ label: 'Lên nguồn, khởi động vào hệ điều hành', mandatory: false, pass: true, note: '' }], ''),
      422,
      /bắt buộc/
    )
  })

  it('TC-030 TC-032 | QC không đạt → sửa lại; QC lần hai đạt → chờ bàn giao (EX-08)', () => {
    const f = new Flow(db).toTesting()
    fails(() => f.qc(false, ''), 422, /mô tả lỗi/)
    f.qc(false, 'Vẫn sập nguồn khi chạy nặng')
    expect(f.case.status).toBe('REWORK')
    expect(f.case.reworkCount).toBe(1)
    f.start()
    expect(f.wo.tasks.at(-1)!.title).toMatch(/Xử lý lại/)
    f.doTasks().finish().qc(true)
    expect(f.case.status).toBe('READY_FOR_DELIVERY')
    expect(f.case.qc.map((q) => q.pass)).toEqual([false, true])
  })

  it('PARAM-10 | sau 2 lần sửa lại vẫn không đạt thì chuyển quản lý xem xét', () => {
    const f = new Flow(db).toTesting()
    for (let i = 0; i < PARAMS.maxRework; i++)
      f.qc(false, `Lỗi lần ${i + 1}`)
        .start()
        .doTasks()
        .finish()
    f.qc(false, 'Lỗi lần 3')
    expect(f.case.status).toBe('MANAGER_REVIEW')
    const ap = db.approvals.find((a) => a.id === f.case.pendingApprovalId)!
    expect(ap.type).toBe('XEM_XET_QC')
    C.decideApproval(db, user(db, 'quanly'), ap.id, { approve: true, note: 'Dừng sửa', option: 'TRA_MAY' })
    expect(f.case.status).toBe('RETURN_PENDING')
  })

  it('1.5 | người kiểm tra chất lượng phải khác người sửa', () => {
    const f = new Flow(db).toTesting()
    f.wo.technicianId = 'u-qc'
    fails(() => f.qc(true), 403)
  })

  it('TC-031 TC-033 | không bàn giao khi QC chưa đạt hoặc thiếu xác nhận người nhận (BR-23, BR-24)', () => {
    const f = new Flow(db).toTesting()
    fails(() => f.handover(), 422)
    f.qc(true)
    fails(() => f.handover({ signed: false }), 422, /xác nhận/)
    fails(() => f.handover({ recipientName: '  ' }), 422, /người nhận/)
    expect(f.case.status).toBe('READY_FOR_DELIVERY')
  })

  it('TC-034 | bàn giao có xác nhận thì hoàn tất phiếu', () => {
    const f = new Flow(db).toTesting().qc(true).handover({ rating: 5 })
    expect(f.case.status).toBe('COMPLETED')
    expect(f.case.handover).toMatchObject({ relation: 'CHINH_CHU', signed: true, withoutRepair: false, by: 'u-tn' })
  })

  it('BR-23 | trả máy không sửa: bàn giao không cần QC', () => {
    const f = new Flow(db).toEligibility({ repairable: false, tasks: [] })
    C.decideEligibility(db, user(db, 'cskh'), f.c.id, f.v, { decision: 'KHONG_SUA', ruleCode: 'D10', reason: 'Hết linh kiện' })
    C.confirmReturn(db, user(db, 'cskh'), f.c.id, f.v, { text: 'Trả máy nguyên trạng', feeAgreed: true })
    f.handover({ inspectionFee: PARAMS.inspectionFee })
    expect(f.case.status).toBe('COMPLETED')
    expect(f.case.handover!.withoutRepair).toBe(true)
  })

  it('TC-056 | phiếu đã hoàn tất không thao tác tiếp được (không mở lại)', () => {
    const f = new Flow(db).toTesting().qc(true).handover()
    fails(() => f.precheck(), 422)
    fails(() => C.requestCancel(db, user(db, 'tiepnhan'), f.c.id, f.v, 'x'), 422)
    expect(TRANSITIONS.some((t) => t.from === 'COMPLETED')).toBe(false)
  })
})
