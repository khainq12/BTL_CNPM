import { beforeEach, describe, expect, it } from 'vitest'
import * as C from '../../src/commands'
import type { Db } from '../../src/data/db'
import { Flow, newDb, user } from '../support/flow'
import { fails } from '../support/fails'

let db: Db

beforeEach(() => {
  db = newDb()
})

describe('Nhật ký và hủy phiếu (FR-07)', () => {
  it('TC-043 | mỗi lần chuyển trạng thái ghi lịch sử phiếu (from/to/by/at) và nhật ký thao tác', () => {
    const f = new Flow(db).toTesting().qc(true).handover()
    const moves = f.case.events.filter((e) => e.to)
    expect(moves.map((e) => e.to)).toEqual([
      'RECEIVED',
      'PRECHECK',
      'DIAGNOSING',
      'ELIGIBILITY_REVIEW',
      'WO_CREATED',
      'READY_TO_REPAIR',
      'ASSIGNED',
      'IN_REPAIR',
      'TESTING',
      'READY_FOR_DELIVERY',
      'COMPLETED',
    ])
    for (const e of moves.slice(1)) expect(e).toMatchObject({ from: expect.any(String), by: expect.stringMatching(/^u-/), at: expect.any(String) })
    expect(db.audit.filter((a) => a.ref === f.case.code).length).toBeGreaterThanOrEqual(moves.length)
  })

  it('TC-044 | hủy phiếu bắt buộc qua quản lý duyệt và lưu lý do', () => {
    const f = new Flow(db)
    C.requestCancel(db, user(db, 'tiepnhan'), f.c.id, f.v, 'Khách lấy lại máy')
    expect(f.case.status).toBe('RECEIVED')
    fails(() => C.requestCancel(db, user(db, 'cskh'), f.c.id, f.v, 'lần 2'), 422, /chờ quản lý/)
    const ap = db.approvals.find((a) => a.id === f.case.pendingApprovalId)!
    fails(() => C.decideApproval(db, user(db, 'quanly'), ap.id, { approve: false, note: ' ' }), 422, /lý do/)
    C.decideApproval(db, user(db, 'quanly'), ap.id, { approve: true, note: 'Đồng ý' })
    expect(f.case).toMatchObject({ status: 'CANCELLED', cancelReason: 'Khách lấy lại máy' })
    fails(() => C.decideApproval(db, user(db, 'quanly'), ap.id, { approve: true, note: '' }), 409)
  })

  it('TC-055 | khiếu nại gắn với phiếu, chỉ CSKH chuyển lên quản lý, giải quyết phải ghi kết quả', () => {
    const f = new Flow(db)
    C.createComplaint(db, user(db, 'cskh'), f.c.id, 'Thiết bị tái phát lỗi')
    const q = db.complaints[0]
    fails(() => C.updateComplaint(db, user(db, 'quanly'), q.id, 'CHUYEN_QUAN_LY', ''), 403)
    C.updateComplaint(db, user(db, 'cskh'), q.id, 'CHUYEN_QUAN_LY', 'Cần quản lý quyết')
    fails(() => C.updateComplaint(db, user(db, 'quanly'), q.id, 'DA_GIAI_QUYET', ''), 422)
    C.updateComplaint(db, user(db, 'quanly'), q.id, 'DA_GIAI_QUYET', 'Bảo hành lại miễn phí')
    expect(db.complaints[0]).toMatchObject({ status: 'DA_GIAI_QUYET', resolution: 'Bảo hành lại miễn phí' })
    fails(() => C.createComplaint(db, user(db, 'cskh'), 'khong-co', 'x'), 404)
  })
})
