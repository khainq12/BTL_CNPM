import request from 'supertest'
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

describe('Sức khỏe dịch vụ', () => {
  it('liveness và readiness (kết nối PostgreSQL)', async () => {
    expect((await request(ctx.http).get('/api/v1/health')).body.status).toBe('ok')
    const r = await request(ctx.http).get('/api/v1/health/ready')
    expect(r.status).toBe(200)
    expect(r.body).toMatchObject({ status: 'ready', database: 'up' })
  })

  it('OpenAPI (Swagger) mô tả các endpoint chính', async () => {
    const r = await request(ctx.http).get('/api/docs/openapi.json')
    expect(r.status).toBe(200)
    expect(Object.keys(r.body.paths)).toEqual(expect.arrayContaining(['/api/v1/cases', '/api/v1/cases/{id}/eligibility', '/api/v1/public/lookup']))
  })
})

describe('Kiểm tra dữ liệu đầu vào', () => {
  it('sai kiểu dữ liệu trả 400 kèm trường lỗi; vi phạm quy tắc nghiệp vụ trả 422', async () => {
    const bad = await as(ctx.http, 'tiepnhan').post('/cases', { ...intake(), device: { kind: 'tablet' } }, { 'Idempotency-Key': 'v-1' })
    expect(bad.status).toBe(400)
    expect(bad.body.code).toBe('VALIDATION')
    const rule = await as(ctx.http, 'tiepnhan').post('/cases', intake({ symptom: '   ' }), { 'Idempotency-Key': 'v-2' })
    expect(rule.status).toBe(422)
    expect(rule.body).toMatchObject({ code: 'BUSINESS_RULE', message: expect.stringMatching(/lỗi/) })
  })

  it('TC-002 | thiếu mã chống gửi trùng (Idempotency-Key) thì từ chối', async () => {
    expect((await as(ctx.http, 'tiepnhan').post('/cases', intake())).status).toBe(422)
  })

  it('không ghi đè được trường hệ thống (người thao tác, thời điểm) bằng cách gửi thêm khóa lạ', async () => {
    const created = await as(ctx.http, 'tiepnhan').post('/cases', intake(), { 'Idempotency-Key': `mass-${Date.now()}` })
    const r = await as(ctx.http, 'cskh').put(`/cases/${created.body.id}/precheck`, {
      version: created.body.version,
      warranty: 'CON_HAN',
      note: 'ok',
      by: 'u-ql',
      at: '2000-01-01',
    })
    expect(r.status).toBe(200)
    const row = await ctx.prisma.warrantyCase.findUnique({ where: { id: created.body.id } })
    expect((row!.data as { precheck: { by: string; at: string } }).precheck.by).toBe('u-cskh')
    expect((row!.data as { precheck: { at: string } }).precheck.at).not.toMatch(/^2000/)
  })
})
