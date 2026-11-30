import { beforeEach, describe, expect, it } from 'vitest'
import * as C from '../../src/commands'
import type { Db } from '../../src/data/db'
import { Flow, newDb, user } from '../support/flow'
import { fails } from '../support/fails'

let db: Db

beforeEach(() => {
  db = newDb()
})

describe('Cổng khách hàng: yêu cầu trực tuyến và phản hồi báo giá (TV7)', () => {
  const req = (serial = 'ONL-001') => ({
    customer: { name: 'Khách Online', phone: '0977000001' },
    device: { kind: 'printer' as const, brand: 'Canon', model: 'LBP2900', serial },
    symptom: 'Kẹt giấy',
  })

  it('yêu cầu trực tuyến tạo phiếu PENDING_ACCEPT, chống gửi trùng; tiếp nhận lập biên nhận khi khách mang máy tới', () => {
    const c = C.createOnlineRequest(db, req(), 'web-1')
    expect(C.createOnlineRequest(db, req(), 'web-1').id).toBe(c.id)
    expect(c).toMatchObject({ status: 'PENDING_ACCEPT', channel: 'ONLINE' })
    C.acceptOnline(db, user(db, 'tiepnhan'), c.id, c.version, { condition: 'Nguyên vẹn', accessories: [], noAccessories: true, photos: [{ name: 'a.jpg' }] })
    expect(db.cases.find((x) => x.id === c.id)!.status).toBe('RECEIVED')
  })

  it('yêu cầu trực tuyến không gộp serial của khách khác và không lộ chủ sở hữu (QA-DEF-003)', () => {
    const e = fails(() => C.createOnlineRequest(db, { ...req('C02XK1ABJG5H') }, 'web-2'), 422)
    expect(e.message).not.toMatch(/\d{3}\)/)
  })

  it('khách đồng ý báo giá trên cổng → lập lệnh sửa chữa, phương thức ghi "Cổng khách hàng (OTP)"', () => {
    const f = new Flow(db).precheck('HET_HAN').assignDiagnosis().diagnose()
    C.decideEligibility(db, user(db, 'cskh'), f.c.id, f.v, { decision: 'CO_PHI', ruleCode: 'D3', reason: 'Hết hạn', quote: { items: [], labor: 300_000 } })
    C.customerRespondQuote(db, f.c.id, true)
    expect(f.case.status).toBe('READY_TO_REPAIR')
    expect(f.case.quotes.at(-1)).toMatchObject({ status: 'KHACH_DONG_Y', confirmMethod: 'Cổng khách hàng (OTP)' })
    fails(() => C.customerRespondQuote(db, f.c.id, true), 422)
  })
})
