import { beforeEach, describe, expect, it } from 'vitest'
import * as C from '../../src/commands'
import type { Db } from '../../src/data/db'
import { Flow, intakeInput, newDb, user } from '../support/flow'
import { fails } from '../support/fails'

let db: Db

beforeEach(() => {
  db = newDb()
})

describe('Tiếp nhận (FR-01)', () => {
  it('TC-001 | tạo phiếu với đầy đủ thông tin hợp lệ: mã CAS duy nhất, trạng thái RECEIVED, có lịch sử và nhật ký', () => {
    const before = db.cases.length
    const f = new Flow(db)
    expect(db.cases).toHaveLength(before + 1)
    expect(f.case.code).toMatch(/^CAS-\d{8}-\d{4}$/)
    expect(new Set(db.cases.map((c) => c.code)).size).toBe(db.cases.length)
    expect(f.case.status).toBe('RECEIVED')
    expect(f.case.events.at(-1)).toMatchObject({ action: 'Tạo phiếu tiếp nhận', to: 'RECEIVED' })
    expect(db.audit[0]).toMatchObject({ entity: 'PHIEU', ref: f.case.code })
  })

  it.each([
    ['serial', { device: { ...intakeInput().device, serial: '   ' } }, /serial/i],
    ['serial ký tự vô hình', { device: { ...intakeInput().device, serial: '​​' } }, /serial/i],
    ['mô tả lỗi', { symptom: ' \t ' }, /lỗi/],
    ['họ tên', { customer: { name: '', phone: '0911000001' } }, /họ tên/],
    ['số điện thoại sai định dạng', { customer: { name: 'A', phone: '12345' } }, /10 chữ số/],
    ['ảnh hiện trạng', { photos: [] }, /ảnh/],
    ['tình trạng bên ngoài', { condition: '' }, /tình trạng/],
    ['phụ kiện', { accessories: [], noAccessories: false }, /phụ kiện/],
  ])('TC-002 | bỏ trống/sai %s thì từ chối (422) và không tạo phiếu (QA-DEF-001, QA-DEF-002)', (_name, over, msg) => {
    const before = db.cases.length
    fails(() => C.createCase(db, user(db, 'tiepnhan'), intakeInput(over as never), 'k-1'), 422, msg)
    expect(db.cases).toHaveLength(before)
  })

  it('TC-003 | gửi lại cùng mã chống trùng không tạo phiếu thứ hai (EX-13)', () => {
    const input = intakeInput()
    const a = C.createCase(db, user(db, 'tiepnhan'), input, 'same-key')
    const b = C.createCase(db, user(db, 'tiepnhan'), input, 'same-key')
    expect(b.id).toBe(a.id)
    expect(db.cases.filter((c) => c.id === a.id)).toHaveLength(1)
    fails(() => C.createCase(db, user(db, 'tiepnhan'), input, '  '), 422, /chống gửi trùng/)
  })

  it('TC-005 | serial đã thuộc khách khác thì chặn, chỉ lộ 3 số cuối SĐT chủ máy (QA-DEF-003)', () => {
    const owned = db.devices.find((d) => d.serial === 'C02XK1ABJG5H')!
    const e = fails(
      () => C.createCase(db, user(db, 'tiepnhan'), intakeInput({ device: { ...intakeInput().device, serial: owned.serial.toLowerCase() } }), 'k-5'),
      422,
      /khách khác/
    )
    const ownerPhone = db.customers.find((c) => c.id === owned.customerId)!.phone
    expect(e.message).toContain(ownerPhone.slice(-3))
    expect(e.message).not.toContain(ownerPhone)
    expect(owned.customerId).toBe('c1')
  })

  it('TC-005 | serial đã có của chính khách thì dùng lại thiết bị, không tạo thiết bị trùng', () => {
    const owned = db.devices.find((d) => d.serial === 'C02XK1ABJG5H')!
    const owner = db.customers.find((c) => c.id === owned.customerId)!
    const before = db.devices.length
    const c = C.createCase(
      db,
      user(db, 'tiepnhan'),
      intakeInput({ customer: { name: owner.name, phone: owner.phone }, device: { ...intakeInput().device, serial: owned.serial } }),
      'k-5b'
    )
    expect(c.deviceId).toBe(owned.id)
    expect(db.devices).toHaveLength(before)
  })

  it('TC-045 | vai trò khác tiếp nhận không tạo được phiếu (403)', () => {
    for (const u of ['cskh', 'ktv.an', 'kho', 'qc', 'quanly']) fails(() => C.createCase(db, user(db, u), intakeInput(), `k-${u}`), 403)
  })
})
