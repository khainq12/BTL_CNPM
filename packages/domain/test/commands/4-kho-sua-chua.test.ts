import { beforeEach, describe, expect, it } from 'vitest'
import * as C from '../../src/commands'
import type { Db } from '../../src/data/db'
import { Flow, intakeInput, newDb, user } from '../support/flow'
import { fails } from '../support/fails'

let db: Db

beforeEach(() => {
  db = newDb()
})

describe('Lệnh sửa chữa, kho, phân công (FR-03, FR-04)', () => {
  it('TC-015 | không có lệnh sửa chữa khi chưa có quyết định đủ điều kiện', () => {
    const f = new Flow(db).toEligibility()
    expect(f.case.workOrderId).toBeUndefined()
    fails(() => C.assignRepair(db, user(db, 'dieuphoi'), f.c.id, f.v, 'u-ktv1'), 422)
  })

  it('TC-016 TC-017 | phương án được duyệt thì tự lập WO với nhiều công việc', () => {
    const f = new Flow(db).toEligibility().free()
    expect(f.wo.code).toMatch(/^WO-\d{4}$/)
    expect(f.wo.tasks).toHaveLength(2)
    expect(f.case.sla.planConfirmedAt).toBeTruthy()
  })

  it('TC-018 | không hoàn tất sửa khi còn công việc chưa xong (BR-19)', () => {
    const f = new Flow(db).toEligibility().free().assignRepair().start()
    fails(() => f.finish(), 422, /chưa hoàn thành/)
    f.doTasks().finish()
    expect(f.case.status).toBe('TESTING')
  })

  it('TC-019 TC-020 TC-022 | thiếu linh kiện → chờ linh kiện + đề nghị mua; đủ hàng → giữ, cấp phát, ghi biến động kho', () => {
    const p3 = db.parts.find((p) => p.id === 'p3')! // còn khả dụng 1
    const f = new Flow(db).toEligibility({ parts: [{ partId: 'p3', qty: 2 }] }).free()
    expect(f.case.status).toBe('WO_CREATED')
    f.reserve() // giữ được 1
    expect(p3.reserved).toBe(2)
    C.markShortage(db, user(db, 'kho'), f.wo.id, 'Thiếu 1 pin')
    expect(f.case.status).toBe('WAITING_PARTS')
    const purchase = db.approvals.find((a) => a.type === 'MUA_LINH_KIEN' && a.woId === f.wo.id)!
    expect(purchase.qty).toBe(1)
    expect(f.case.sla.pauses.at(-1)).toMatchObject({ reason: 'CHO_LINH_KIEN' })
    C.decideApproval(db, user(db, 'quanly'), purchase.id, { approve: true, note: 'Mua' })
    C.stockIn(db, user(db, 'kho'), 'p3', 1, 'Hàng về')
    expect(db.approvals.find((a) => a.id === purchase.id)!.received).toBe(1)
    f.reserve()
    expect(f.case.status).toBe('READY_TO_REPAIR')
    expect(f.case.sla.pauses.at(-1)!.end).toBeTruthy()
    f.assignRepair().issue()
    expect(f.wo.parts[0]).toMatchObject({ qty: 2, issued: 2, reserved: 0 })
    expect(db.stockMoves[0]).toMatchObject({ type: 'XUAT', partId: 'p3', qty: 2, woCode: f.wo.code })
  })

  it('TC-021 TC-050 | không giữ vượt tồn khả dụng; tồn không bao giờ âm (BR-14)', () => {
    const p3 = db.parts.find((p) => p.id === 'p3')!
    const a = new Flow(db).toEligibility({ parts: [{ partId: 'p3', qty: 1 }] }).free()
    const b = new Flow(db, intakeInput({ customer: { name: 'B', phone: '0911000002' } })).toEligibility({ parts: [{ partId: 'p3', qty: 1 }] }).free()
    a.reserve()
    fails(() => b.reserve(), 422, /khả dụng|Báo thiếu/)
    expect(p3.onHand - p3.reserved).toBe(0)
    expect(p3.reserved).toBeLessThanOrEqual(p3.onHand)
  })

  it('TC-023 | linh kiện cấp mà không dùng hết thì chờ trả kho và nhập lại tồn (BR-16)', () => {
    const p2 = db.parts.find((p) => p.id === 'p2')!
    const f = new Flow(db)
      .toEligibility({ parts: [{ partId: 'p2', qty: 2 }] })
      .free()
      .reserve()
      .assignRepair()
      .issue()
    const onHand = p2.onHand
    f.start().doTasks().finish('ktv.an', { p2: 1 })
    expect(f.wo.parts[0]).toMatchObject({ used: 1, returnPending: 1 })
    C.confirmPartReturn(db, user(db, 'kho'), f.wo.id, 'p2')
    expect(p2.onHand).toBe(onHand + 1)
    expect(db.stockMoves[0]).toMatchObject({ type: 'TRA', qty: 1 })
  })

  it('TC-024 TC-025 | phân công KTV; đổi người phải ghi lý do và giữ lịch sử phân công (BR-11, EX-07)', () => {
    const f = new Flow(db).toEligibility().free().assignRepair('u-ktv1')
    expect(f.case.status).toBe('ASSIGNED')
    fails(() => f.assignRepair('u-ktv2'), 422, /lý do/)
    f.assignRepair('u-ktv2', 'KTV An nghỉ ốm')
    expect(f.wo.technicianId).toBe('u-ktv2')
    expect(f.wo.assignHistory.map((h) => [h.from, h.to, h.reason])).toEqual([
      [undefined, 'u-ktv1', undefined],
      ['u-ktv1', 'u-ktv2', 'KTV An nghỉ ốm'],
    ])
    fails(() => f.start('ktv.an'), 403)
  })

  it('TC-026 | không giao việc cho tài khoản đã khóa hoặc không phải KTV', () => {
    const f = new Flow(db).precheck()
    db.users.find((u) => u.id === 'u-ktv3')!.active = false
    fails(() => C.assignDiagnosis(db, user(db, 'dieuphoi'), f.c.id, f.v, 'u-ktv3'), 422)
    fails(() => C.assignDiagnosis(db, user(db, 'dieuphoi'), f.c.id, f.v, 'u-qc'), 422)
  })

  it('TC-049 | thao tác với version cũ bị từ chối 409, không ghi đè thay đổi của người khác (EX-14)', () => {
    const f = new Flow(db)
    const stale = f.v
    f.precheck()
    fails(() => C.requestCancel(db, user(db, 'tiepnhan'), f.c.id, stale, 'Khách đổi ý'), 409)
  })

  it('BR-12 | đổi phương án khi đang sửa: KTV đề xuất, CSKH chấp nhận miễn phí, công việc mới được thêm', () => {
    const f = new Flow(db).toEligibility().free().assignRepair().start()
    C.proposePlanChange(db, user(db, 'ktv.an'), f.c.id, f.v, {
      finding: 'Hỏng thêm quạt',
      newPlan: 'Thay IC + quạt',
      addTasks: [{ title: 'Thay quạt', minutes: 20 }],
      addParts: [],
      extraLabor: 0,
    })
    fails(() => C.toggleTask(db, user(db, 'ktv.an'), f.wo.id, f.wo.tasks[0].id), 422, /đổi phương án/)
    C.reviewPlanChange(db, user(db, 'cskh'), f.c.id, f.v, { result: 'MIEN_PHI', note: 'Trong phạm vi bảo hành' })
    expect(f.wo.tasks.map((t) => t.title)).toContain('Thay quạt')
    f.doTasks().finish()
    expect(f.case.status).toBe('TESTING')
  })
})
