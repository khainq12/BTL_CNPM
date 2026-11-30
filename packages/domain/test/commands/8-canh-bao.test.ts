import { beforeEach, describe, expect, it } from 'vitest'
import * as C from '../../src/commands'
import { emptyDb, type Db } from '../../src/data/db'
import { ALERT_RECIPIENTS } from '../../src/rules/alerts'
import { workspaceView } from '../../src/views/access'
import { publicHistory } from '../../src/views/public'
import { Flow, intakeInput, newDb, user } from '../support/flow'
import { fails } from '../support/fails'

const later = () => Date.now() + 10 * 24 * 3600_000
let db: Db

beforeEach(() => {
  db = newDb()
  db.cases = []
})

// Phiếu đang sửa, quét sau 10 ngày nên chắc chắn quá hạn.
const late = () => {
  const f = new Flow(db).toEligibility().free().assignRepair().start()
  C.scanAlerts(db, later())
  return { f, a: db.alerts.find((x) => x.caseId === f.c.id)! }
}
const quoteLate = () => {
  const f = new Flow(db).precheck('HET_HAN').assignDiagnosis().diagnose()
  C.decideEligibility(db, user(db, 'cskh'), f.c.id, f.v, { decision: 'CO_PHI', ruleCode: 'D3', reason: 'Hết hạn', quote: { items: [], labor: 50_000 } })
  C.scanAlerts(db, later())
  return { f, a: db.alerts.find((x) => x.caseId === f.c.id)! }
}

describe('Sinh và tự đóng cảnh báo (BR-25)', () => {
  it('TC-039 | quét lại không sinh trùng, không làm đổi phiếu', () => {
    const { f, a } = late()
    const before = JSON.stringify(f.case)
    expect(a).toMatchObject({ kind: 'QUA_HAN', status: 'MOI' })
    expect(C.scanAlerts(db, later())).toEqual({ created: 0, closed: 0 })
    expect(JSON.stringify(f.case)).toBe(before)
  })

  it('sửa xong, bàn giao được thì cảnh báo tự đóng và ghi là hệ thống đóng', () => {
    const { f, a } = late()
    f.doTasks().finish().qc(true)
    expect(C.scanAlerts(db, later()).closed).toBe(1)
    expect(a).toMatchObject({ status: 'DA_XU_LY', autoClosed: true })
    expect(a.log.at(-1)!.by).toBe('he-thong')
  })

  it('cảnh báo đã xử lý không mở lại khi cùng một vi phạm vẫn còn', () => {
    const { a } = late()
    C.handleAlert(db, user(db, 'dieuphoi'), a.id, 'Đã thêm người hỗ trợ')
    expect(C.scanAlerts(db, later())).toEqual({ created: 0, closed: 0 })
    expect(a).toMatchObject({ status: 'DA_XU_LY', result: 'Đã thêm người hỗ trợ' })
  })

  it('phiếu không còn trong dữ liệu thì cảnh báo được đóng, không gây lỗi', () => {
    const { a } = late()
    C.scanAlerts(Object.assign(emptyDb(), { alerts: db.alerts }))
    expect(a.status).toBe('DA_XU_LY')
  })
})

describe('Xử lý và chuyển quản lý (BR-25)', () => {
  it('điều phối viên xử lý: bắt buộc ghi kết quả, lưu người xử lý và nhật ký', () => {
    const { f, a } = late()
    fails(() => C.handleAlert(db, user(db, 'dieuphoi'), a.id, ' ​ '), 422, /kết quả/)
    expect(a.status).toBe('MOI')
    C.handleAlert(db, user(db, 'dieuphoi'), a.id, 'Đổi kỹ thuật viên')
    expect(a.log).toMatchObject([{ by: 'u-dp', status: 'DA_XU_LY', text: 'Đổi kỹ thuật viên' }])
    expect(db.audit[0]).toMatchObject({ ref: f.c.code, by: 'u-dp', detail: 'Đổi kỹ thuật viên' })
  })

  it('đã chuyển quản lý thì điều phối viên không tự đóng, quản lý mới xử lý được', () => {
    const { a } = late()
    fails(() => C.escalateAlert(db, user(db, 'dieuphoi'), a.id, ''), 422, /lý do/)
    C.escalateAlert(db, user(db, 'dieuphoi'), a.id, 'Cần mua gấp linh kiện ngoài hạn mức')
    expect(a.status).toBe('CHUYEN_QUAN_LY')
    fails(() => C.handleAlert(db, user(db, 'dieuphoi'), a.id, 'x'), 403, /quản lý/)
    fails(() => C.escalateAlert(db, user(db, 'dieuphoi'), a.id, 'x'), 403)
    C.handleAlert(db, user(db, 'quanly'), a.id, 'Đã duyệt mua')
    expect(a).toMatchObject({ status: 'DA_XU_LY', result: 'Đã duyệt mua' })
    expect(a.log).toHaveLength(2)
  })

  it('hai người cùng xử lý: người sau nhận 409, kết quả người trước giữ nguyên', () => {
    const { a } = late()
    C.handleAlert(db, user(db, 'dieuphoi'), a.id, 'Lần 1')
    fails(() => C.handleAlert(db, user(db, 'quanly'), a.id, 'Lần 2'), 409)
    expect(a.result).toBe('Lần 1')
  })

  it('PARAM-15 | chờ linh kiện quá lâu gửi cả điều phối viên và quản lý', () => {
    expect(ALERT_RECIPIENTS.CHO_LINH_KIEN).toEqual(['DP', 'QL'])
  })

  it('vai trò không liên quan luôn nhận 403, kể cả khi cảnh báo đã xử lý', () => {
    const { a } = late()
    C.handleAlert(db, user(db, 'dieuphoi'), a.id, 'Xong')
    fails(() => C.handleAlert(db, user(db, 'kho'), a.id, 'x'), 403)
  })

  it.each(['tiepnhan', 'ktv.an', 'kho', 'qc', 'cskh'])('%s không xử lý được cảnh báo hạn', (u) => {
    const { a } = late()
    fails(() => C.handleAlert(db, user(db, u), a.id, 'x'), 403)
  })

  it('PARAM-04 | cảnh báo báo giá chỉ gửi CSKH và CSKH xử lý, không chuyển quản lý', () => {
    const { f, a } = quoteLate()
    expect(a.kind).toBe('BAO_GIA_CHUA_TRA_LOI')
    fails(() => C.handleAlert(db, user(db, 'dieuphoi'), a.id, 'x'), 403)
    fails(() => C.escalateAlert(db, user(db, 'cskh'), a.id, 'x'), 403)
    C.handleAlert(db, user(db, 'cskh'), a.id, 'Đã gọi, khách hẹn mai trả lời')
    expect(f.case.status).toBe('QUOTED') // không tự coi là từ chối
  })

  it('mỗi vai trò chỉ nhận cảnh báo của mình', () => {
    late()
    quoteLate()
    const kinds = (u: string) => [...new Set(workspaceView(db, user(db, u)).alerts.map((a) => a.kind))]
    expect(kinds('dieuphoi')).toEqual(['QUA_HAN'])
    expect(kinds('quanly')).toEqual(['QUA_HAN'])
    expect(kinds('cskh')).toEqual(['BAO_GIA_CHUA_TRA_LOI'])
    for (const u of ['tiepnhan', 'ktv.an', 'kho', 'qc']) expect(kinds(u)).toEqual([])
  })
})

describe('Lịch sử thiết bị cho khách (StRS-04)', () => {
  it('cho thấy linh kiện đã thay và hạn bảo hành sau sửa; không lộ giá, mã kho, người xử lý', () => {
    const input = intakeInput()
    const f = new Flow(db, input).toEligibility({ parts: [{ partId: 'p1', qty: 1 }] }).free()
    f.reserve().assignRepair().issue().start().doTasks().finish('ktv.an', { p1: 1 }).qc(true).handover()
    const other = new Flow(db, intakeInput({ customerId: f.case.customerId }))
    const part = db.parts.find((p) => p.id === 'p1')!
    const h = publicHistory(db, f.case)
    const own = h.find((x) => x.code === f.c.code)!
    expect(own).toMatchObject({ sameDevice: true, replacedParts: [{ name: part.name, qty: 1 }] })
    expect(own.warrantyUntil! > f.case.handover!.at).toBe(true)
    expect(h.find((x) => x.code === other.c.code)).toMatchObject({ sameDevice: false, replacedParts: [], warrantyUntil: undefined })
    const json = JSON.stringify(h)
    expect(json).not.toContain(part.sku)
    expect(json).not.toMatch(/u-ktv|price|"by"|0911000001/)
  })

  it('phiếu chưa hoàn tất thì chưa hiện linh kiện', () => {
    const f = new Flow(db).toEligibility({ parts: [{ partId: 'p1', qty: 1 }] }).free()
    f.reserve().assignRepair().issue().start().doTasks().finish('ktv.an', { p1: 1 })
    expect(publicHistory(db, f.case)[0]).toMatchObject({ replacedParts: [], warrantyUntil: undefined })
  })
})
