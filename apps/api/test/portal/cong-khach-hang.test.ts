import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { as, boot, resetTokens } from '../support/helpers'

let ctx: Awaited<ReturnType<typeof boot>>

beforeAll(async () => {
  resetTokens()
  ctx = await boot()
})

afterAll(async () => {
  await ctx.app.close()
})

describe('Customer Portal API (TV7)', () => {
  const lookup = (code: string, phone: string) => request(ctx.http).post('/api/v1/public/lookup').send({ code, phone })

  it('TC-048 | tra cứu cần cả mã phiếu và SĐT; sai mã hay sai SĐT đều cùng 404', async () => {
    const ok = await lookup('CAS-20261106-0041', '0912345678')
    expect(ok.status).toBe(200)
    expect(ok.body.case).toMatchObject({ code: 'CAS-20261106-0041', stepLabel: 'Đang sửa chữa' })
    const wrongPhone = await lookup('CAS-20261106-0041', '0900000000')
    const wrongCode = await lookup('CAS-20990101-9999', '0912345678')
    expect([wrongPhone.status, wrongCode.status]).toEqual([404, 404])
    expect(wrongPhone.body.message).toBe(wrongCode.body.message)
    expect((await lookup('C02XK1ABJG5H', '0912345678')).status).toBe(404)
  })

  it('TC-047 TC-054 TC-058 | khách không nhận ghi chú nội bộ, người xử lý, trạng thái nội bộ; lịch sử chỉ gồm phiếu của mình', async () => {
    const r = await lookup('CAS-20261106-0041', '0912345678')
    const s = JSON.stringify(r.body)
    expect(s).not.toMatch(/u-ktv|u-cskh|diagnosis|reworkCount|"status"|"by"|passwordHash|0912345678/)
    const own = await ctx.prisma.warrantyCase.findMany({ where: { customer: { phone: '0912345678' } }, select: { code: true } })
    expect(r.body.history.map((h: { code: string }) => h.code).sort()).toEqual(own.map((x) => x.code).sort())
  })

  it('khách gửi yêu cầu trực tuyến → phiếu PENDING_ACCEPT; tiếp nhận thấy và lập biên nhận', async () => {
    const key = `web-${Date.now()}`
    const body = {
      customer: { name: 'Khách Online', phone: '0977123456' },
      device: { kind: 'printer', brand: 'Canon', model: 'LBP2900', serial: `ONL${Date.now()}` },
      symptom: 'Kẹt giấy liên tục',
    }
    const r = await request(ctx.http).post('/api/v1/public/requests').set('Idempotency-Key', key).send(body)
    expect(r.status).toBe(201)
    expect(r.body).toMatchObject({ code: expect.stringMatching(/^CAS-/), status: 'PENDING_ACCEPT' })
    const again = await request(ctx.http).post('/api/v1/public/requests').set('Idempotency-Key', key).send(body)
    expect(again.body.code).toBe(r.body.code)
    const ws = await as(ctx.http, 'tiepnhan').get('/workspace')
    const c = ws.body.cases.find((x: { code: string }) => x.code === r.body.code)
    expect(c).toMatchObject({ status: 'PENDING_ACCEPT', channel: 'ONLINE' })
    const acc = await as(ctx.http, 'tiepnhan').post(`/cases/${c.id}/accept-online`, {
      version: c.version,
      condition: 'Nguyên vẹn',
      accessories: [],
      noAccessories: true,
      photos: [{ name: 'a.jpg' }],
    })
    expect(acc.body.status).toBe('RECEIVED')
  })

  it('TC-008 | khách đồng ý báo giá bằng OTP trên cổng: sai OTP bị từ chối, đúng OTP thì lập lệnh sửa chữa', async () => {
    const c = await ctx.prisma.warrantyCase.findFirst({ where: { status: 'QUOTED' }, include: { customer: true } })
    const base = { code: c!.code, phone: c!.customer.phone, accepted: true }
    expect(
      (
        await request(ctx.http)
          .post('/api/v1/public/quote-response')
          .send({ ...base, otp: '111111' })
      ).status
    ).toBe(422)
    expect(
      (
        await request(ctx.http)
          .post('/api/v1/public/quote-response')
          .send({ ...base, otp: '000000' })
      ).status
    ).toBe(200)
    const after = await ctx.prisma.warrantyCase.findUnique({ where: { id: c!.id } })
    expect(['WO_CREATED', 'READY_TO_REPAIR']).toContain(after!.status)
    await ctx.worker.drain()
    const view = await lookup(c!.code, c!.customer.phone)
    expect(view.body.notifications.length).toBeGreaterThan(0)
  })
})
