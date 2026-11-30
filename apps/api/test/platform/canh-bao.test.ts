import request from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { as, boot, intake, QC_LAPTOP, resetTokens } from '../support/helpers'

// Cảnh báo chậm trễ, nhắc báo giá và lịch sử thiết bị, chạy trên PostgreSQL thật.
const DAY = 24 * 3600_000
let ctx: Awaited<ReturnType<typeof boot>>
beforeAll(async () => {
  resetTokens()
  ctx = await boot()
})
afterAll(async () => {
  await ctx.app.close()
})
beforeEach(async () => {
  await ctx.prisma.alert.deleteMany()
})

type Case = { id: string; code: string; version: number; status: string }
const ok = async (r: Promise<{ status: number; body: unknown }>) => {
  const x = await r
  expect(x.status, JSON.stringify(x.body)).toBeLessThan(300)
  return x.body as Case
}
const diag = {
  cause: 'Hỏng IC',
  causeType: 'PHAN_CUNG',
  severity: 'NHE',
  repairable: true,
  plan: 'Thay IC',
  tasks: [{ title: 'Thay IC', minutes: 30 }],
  laborEstimate: 0,
}
async function toReview(warranty: string, parts: { partId: string; qty: number }[] = [], over = intake()) {
  let c = await ok(as(ctx.http, 'tiepnhan').post('/cases', over, { 'Idempotency-Key': `al-${Date.now()}-${Math.random()}` }))
  c = await ok(as(ctx.http, 'cskh').put(`/cases/${c.id}/precheck`, { version: c.version, warranty, note: 'x' }))
  c = await ok(as(ctx.http, 'dieuphoi').put(`/cases/${c.id}/diagnosis-assignment`, { version: c.version, techId: 'u-ktv1' }))
  return ok(as(ctx.http, 'ktv.an').put(`/cases/${c.id}/diagnosis`, { version: c.version, ...diag, parts }))
}
const decide = (c: Case, body: object) => ok(as(ctx.http, 'cskh').put(`/cases/${c.id}/eligibility`, { version: c.version, reason: 'x', ...body }))
const free = { decision: 'MIEN_PHI', ruleCode: 'D1' }
const late = async () => {
  const c = await decide(await toReview('CON_HAN'), free)
  await ctx.worker.scan(Date.now() + 10 * DAY)
  return { c, a: (await ctx.prisma.alert.findFirst({ where: { caseId: c.id, kind: 'QUA_HAN' } }))! }
}

describe('Xử lý cảnh báo (BR-25)', () => {
  it('TC-039 | điều phối chuyển quản lý, quản lý ghi kết quả; mọi bước lưu ở CSDL, phiếu không đổi version', async () => {
    const { c, a } = await late()
    expect((await as(ctx.http, 'dieuphoi').post(`/alerts/${a.id}/escalate`, { note: '' })).status).toBe(422)
    expect((await as(ctx.http, 'dieuphoi').post(`/alerts/${a.id}/escalate`, { note: 'Vượt thẩm quyền' })).status).toBe(204)
    expect((await as(ctx.http, 'dieuphoi').post(`/alerts/${a.id}/handle`, { note: 'x' })).status).toBe(403)
    expect((await as(ctx.http, 'quanly').post(`/alerts/${a.id}/handle`, { note: 'Đã duyệt tăng ca' })).status).toBe(204)
    const row = await ctx.prisma.alert.findUnique({ where: { id: a.id } })
    expect(row).toMatchObject({ status: 'DA_XU_LY', data: { result: 'Đã duyệt tăng ca' } })
    expect((row!.data as { log: unknown[] }).log).toHaveLength(2)
    expect((await ctx.prisma.warrantyCase.findUnique({ where: { id: c.id } }))!.version).toBe(c.version)
    await ctx.worker.drain()
    expect(await ctx.prisma.notification.count({ where: { caseId: c.id, channel: 'NOI_BO', message: { contains: 'chuyển quản lý' } } })).toBe(1)
  })

  it('NFR-02 | hai người ghi kết quả cùng lúc: một 204, một 409', async () => {
    const { a } = await late()
    const r = await Promise.all(['dieuphoi', 'quanly'].map((u) => as(ctx.http, u).post(`/alerts/${a.id}/handle`, { note: u })))
    expect(r.map((x) => x.status).sort()).toEqual([204, 409])
  })

  it('hai tiến trình quét cùng lúc không sinh cảnh báo trùng', async () => {
    const c = await decide(await toReview('CON_HAN'), free)
    const at = Date.now() + 10 * DAY
    await Promise.all([ctx.worker.scan(at), ctx.worker.scan(at)])
    expect(await ctx.prisma.alert.count({ where: { caseId: c.id } })).toBe(1)
  })

  it('AT-14 | vai trò không liên quan: API 403, danh sách làm việc không có cảnh báo', async () => {
    const { a } = await late()
    for (const u of ['tiepnhan', 'ktv.an', 'kho', 'qc', 'cskh']) {
      expect((await as(ctx.http, u).post(`/alerts/${a.id}/handle`, { note: 'x' })).status, u).toBe(403)
      const ws = await as(ctx.http, u).get('/workspace')
      expect(ws.body.alerts.some((x: { id: string }) => x.id === a.id)).toBe(false)
    }
    for (const u of ['dieuphoi', 'quanly']) {
      const list = await as(ctx.http, u).get('/alerts')
      expect(list.body.some((x: { id: string }) => x.id === a.id)).toBe(true)
    }
    expect((await request(ctx.http).get('/api/v1/alerts')).status).toBe(401)
    expect((await as(ctx.http, 'dieuphoi').post('/alerts/khong-co/handle', { note: 'x' })).status).toBe(404)
  })

  it('hết chậm thì cảnh báo tự đóng ở lần quét sau, cả khi phiếu đã kết thúc', async () => {
    const { c, a } = await late()
    await ctx.prisma.warrantyCase.update({ where: { id: c.id }, data: { status: 'COMPLETED' } })
    await ctx.worker.scan(Date.now() + 10 * DAY)
    expect(await ctx.prisma.alert.findUnique({ where: { id: a.id } })).toMatchObject({ status: 'DA_XU_LY', data: { autoClosed: true } })
  })
})

describe('Nhắc báo giá (PARAM-18, PARAM-04)', () => {
  it('nhắc mỗi lần đúng một tin, khách thấy trên cổng; quá 5 ngày làm việc thì báo CSKH', async () => {
    const over = intake()
    const c = await decide(await toReview('HET_HAN', [], over), { decision: 'CO_PHI', ruleCode: 'D3', quote: { items: [], labor: 90_000 } })
    const count = () => ctx.prisma.notification.count({ where: { caseId: c.id, message: { contains: 'Nhắc lần' } } })
    const { addWorkingMinutes, WORK_DAY_MINUTES } = await import('@woms/domain')
    const after = (d: number) => addWorkingMinutes(Date.now(), d * WORK_DAY_MINUTES) + 60_000
    await ctx.worker.scan(after(1))
    expect(await count()).toBe(0)
    for (const [d, n] of [
      [2, 1],
      [3, 1],
      [4, 2],
      [4.5, 2],
      [5, 2],
    ]) {
      await ctx.worker.scan(after(d))
      expect(await count(), `${d} ngày`).toBe(n)
    }
    const a = await ctx.prisma.alert.findFirst({ where: { caseId: c.id, kind: 'BAO_GIA_CHUA_TRA_LOI' } })
    expect(a).toBeTruthy()
    expect((await as(ctx.http, 'cskh').post(`/alerts/${a!.id}/handle`, { note: 'Khách hẹn mai trả lời' })).status).toBe(204)
    expect((await ctx.prisma.warrantyCase.findUnique({ where: { id: c.id } }))!.status).toBe('QUOTED')
    const p = await request(ctx.http)
      .post('/api/v1/public/lookup')
      .send({ code: c.code, phone: (over.customer as { phone: string }).phone })
    expect(p.body.notifications.filter((n: { text: string }) => /Nhắc lần/.test(n.text))).toHaveLength(2)
    expect(JSON.stringify(p.body)).not.toMatch(/Liên hệ trực tiếp|Khách hẹn mai/) // cảnh báo nội bộ không lộ cho khách
  })
})

describe('Lịch sử thiết bị trên cổng khách (StRS-04)', () => {
  it('thấy linh kiện đã thay và hạn bảo hành sau sửa; khách khác không thấy', async () => {
    const over = intake()
    let c = await decide(await toReview('CON_HAN', [{ partId: 'p1', qty: 1 }], over), free)
    const detail = async () => (await as(ctx.http, 'quanly').get(`/cases/${c.id}`)).body as { case: Case; workOrder: { id: string; tasks: { id: string }[] } }
    const ver = async () => (await detail()).case.version
    const wo = (await detail()).workOrder.id
    await ok(as(ctx.http, 'kho').post(`/work-orders/${wo}/reserve`))
    c = await ok(as(ctx.http, 'dieuphoi').put(`/cases/${c.id}/repair-assignment`, { version: await ver(), techId: 'u-ktv1' }))
    await ok(as(ctx.http, 'kho').post(`/work-orders/${wo}/issue`))
    await ok(as(ctx.http, 'ktv.an').post(`/cases/${c.id}/repair/start`, { version: await ver() }))
    for (const t of (await detail()).workOrder.tasks) await ok(as(ctx.http, 'ktv.an').patch(`/work-orders/${wo}/tasks/${t.id}/toggle`))
    await ok(as(ctx.http, 'ktv.an').post(`/cases/${c.id}/repair/finish`, { version: await ver(), used: { p1: 1 }, note: '' }))
    await ok(as(ctx.http, 'qc').post(`/cases/${c.id}/qc`, { version: await ver(), items: QC_LAPTOP, defect: '' }))
    await ok(
      as(ctx.http, 'tiepnhan').post(`/cases/${c.id}/handover`, {
        version: await ver(),
        recipientName: 'A',
        recipientPhone: '',
        relation: 'CHINH_CHU',
        idNote: 'CCCD',
        accessoriesOk: true,
        conditionOk: true,
        inspectionFee: 0,
        signed: true,
      })
    )
    const phone = (over.customer as { phone: string }).phone
    const look = (code: string, p: string) => request(ctx.http).post('/api/v1/public/lookup').send({ code, phone: p })
    const part = await ctx.prisma.part.findUnique({ where: { id: 'p1' } })
    const r = await look(c.code, phone)
    expect(r.body.history).toHaveLength(1)
    expect(r.body.history[0]).toMatchObject({ code: c.code, sameDevice: true, replacedParts: [{ name: part!.name, qty: 1 }] })
    expect(Date.parse(r.body.history[0].warrantyUntil)).toBeGreaterThan(Date.now() + 170 * DAY)
    expect((await look(c.code, '0900000000')).status).toBe(404)
  })
})
