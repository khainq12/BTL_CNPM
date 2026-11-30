import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { as, boot, intake, resetTokens } from '../support/helpers'

let ctx: Awaited<ReturnType<typeof boot>>

beforeAll(async () => {
  resetTokens()
  ctx = await boot()
})

afterAll(async () => {
  await ctx.app.close()
})

const newCase = async () => {
  const r = await as(ctx.http, 'tiepnhan').post('/cases', intake(), { 'Idempotency-Key': `c-${Date.now()}-${Math.random()}` })
  expect(r.status).toBe(201)
  return r.body as { id: string; code: string; version: number }
}

describe('Đồng thời và nhất quán (NFR-02)', () => {
  it('TC-049 | hai người cùng thao tác một phiếu với cùng version: một thành công, một nhận 409', async () => {
    const c = await newCase()
    const [a, b] = await Promise.all([
      as(ctx.http, 'cskh').put(`/cases/${c.id}/precheck`, { version: c.version, warranty: 'CON_HAN', note: 'A' }),
      as(ctx.http, 'tiepnhan').post(`/cases/${c.id}/cancel-request`, { version: c.version, reason: 'B' }),
    ])
    expect([a.status, b.status].sort()).toEqual([200, 409])
    const row = await ctx.prisma.warrantyCase.findUnique({ where: { id: c.id } })
    expect(row!.version).toBe(c.version + 1)
  })

  it('TC-027 | hai lần phân công đồng thời một phiếu: chỉ một lần được ghi', async () => {
    const c = await newCase()
    const p = await as(ctx.http, 'cskh').put(`/cases/${c.id}/precheck`, { version: c.version, warranty: 'CON_HAN', note: '' })
    const [a, b] = await Promise.all(
      ['u-ktv1', 'u-ktv2'].map((techId) => as(ctx.http, 'dieuphoi').put(`/cases/${c.id}/diagnosis-assignment`, { version: p.body.version, techId }))
    )
    expect([a.status, b.status].sort()).toEqual([200, 409])
  })

  it('TC-003 | gửi trùng song song cùng Idempotency-Key chỉ tạo một phiếu', async () => {
    const body = intake()
    const key = `dup-${Date.now()}`
    const before = await ctx.prisma.warrantyCase.count()
    const rs = await Promise.all([1, 2, 3].map(() => as(ctx.http, 'tiepnhan').post('/cases', body, { 'Idempotency-Key': key })))
    expect(rs.every((r) => r.status === 201)).toBe(true)
    expect(new Set(rs.map((r) => r.body.id)).size).toBe(1)
    expect(await ctx.prisma.warrantyCase.count()).toBe(before + 1)
  })

  it('TC-021 TC-050 | hai lệnh cùng giữ linh kiện cuối cùng: chỉ một lệnh giữ được, tồn không âm', async () => {
    const part = await ctx.prisma.part.findUnique({ where: { id: 'p3' } })
    const free = part!.onHand - part!.reserved
    const wos: string[] = []
    for (let i = 0; i < free + 1; i++) {
      const c = await newCase()
      let v = c.version
      const step = async (r: Promise<{ status: number; body: { version: number } }>) => {
        const x = await r
        expect(x.status, JSON.stringify(x.body)).toBe(200)
        v = x.body.version
      }
      await step(as(ctx.http, 'cskh').put(`/cases/${c.id}/precheck`, { version: v, warranty: 'CON_HAN', note: '' }))
      await step(as(ctx.http, 'dieuphoi').put(`/cases/${c.id}/diagnosis-assignment`, { version: v, techId: 'u-ktv1' }))
      await step(
        as(ctx.http, 'ktv.an').put(`/cases/${c.id}/diagnosis`, {
          version: v,
          cause: 'Pin phồng',
          causeType: 'PHAN_CUNG',
          severity: 'NHE',
          repairable: true,
          plan: 'Thay pin',
          tasks: [{ title: 'Thay pin', minutes: 20 }],
          parts: [{ partId: 'p3', qty: 1 }],
          laborEstimate: 0,
        })
      )
      await step(as(ctx.http, 'cskh').put(`/cases/${c.id}/eligibility`, { version: v, decision: 'MIEN_PHI', ruleCode: 'D1', reason: 'Còn hạn' }))
      const d = await as(ctx.http, 'quanly').get(`/cases/${c.id}`)
      wos.push(d.body.workOrder.id)
    }
    const rs = await Promise.all(wos.map((w) => as(ctx.http, 'kho').post(`/work-orders/${w}/reserve`)))
    expect(rs.filter((r) => r.status === 204)).toHaveLength(free)
    expect(rs.filter((r) => r.status === 422)).toHaveLength(1)
    const after = await ctx.prisma.part.findUnique({ where: { id: 'p3' } })
    expect(after!.reserved).toBe(after!.onHand)
  })
})
