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

describe('Transactional Outbox (thiết kế Event Handler)', () => {
  it('TC-051 | phiếu và sự kiện CaseCreated được ghi cùng nhau; lệnh bị từ chối không để lại sự kiện', async () => {
    const before = await ctx.prisma.outboxEvent.count()
    const bad = await as(ctx.http, 'tiepnhan').post('/cases', intake({ photos: [] }), { 'Idempotency-Key': `bad-${Date.now()}` })
    expect(bad.status).toBe(422)
    expect(await ctx.prisma.outboxEvent.count()).toBe(before)
    const c = await newCase()
    expect(await ctx.prisma.outboxEvent.count({ where: { aggregateId: c.id, type: 'CaseCreated' } })).toBe(1)
  })

  it('TC-052 | xử lý lại sự kiện đã xử lý không tạo thông báo thứ hai', async () => {
    const c = await newCase()
    await ctx.worker.drain()
    const n1 = await ctx.prisma.notification.count({ where: { caseId: c.id } })
    expect(n1).toBe(1)
    await ctx.prisma.outboxEvent.updateMany({ where: { aggregateId: c.id }, data: { processedAt: null } })
    expect(await ctx.worker.drain()).toBeGreaterThan(0)
    expect(await ctx.prisma.notification.count({ where: { caseId: c.id } })).toBe(n1)
  })

  it('TC-039 | quét SLA sinh cảnh báo nội bộ cho phiếu sắp/quá hạn, quét lại không lặp', async () => {
    const later = Date.now() + 30 * 24 * 3600_000
    expect((await ctx.worker.scan(later)).created).toBeGreaterThan(0)
    expect(await ctx.worker.scan(later)).toEqual({ created: 0, closed: 0, reminders: 0 })
    await ctx.worker.drain()
    const r = await as(ctx.http, 'quanly').get('/notifications/internal')
    expect(r.body.some((n: { message: string }) => /quá hạn/i.test(n.message))).toBe(true)
  })
})
