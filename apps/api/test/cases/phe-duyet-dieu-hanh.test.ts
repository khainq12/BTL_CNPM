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

describe('Quản lý duyệt và bảng điều hành', () => {
  it('BR-07 | báo giá vượt ngưỡng: quản lý duyệt → CSKH gửi khách', async () => {
    const c = await ctx.prisma.warrantyCase.findFirst({ where: { status: 'WAITING_APPROVAL' } })
    const ap = await ctx.prisma.approval.findFirst({ where: { caseId: c!.id, status: 'CHO_DUYET' } })
    expect((await as(ctx.http, 'quanly').post(`/approvals/${ap!.id}/decision`, { approve: true, note: 'Đồng ý' })).status).toBe(204)
    const after = await ctx.prisma.warrantyCase.findUnique({ where: { id: c!.id } })
    expect(after!.status).toBe('ELIGIBILITY_REVIEW')
    expect((await as(ctx.http, 'quanly').post(`/approvals/${ap!.id}/decision`, { approve: true, note: '' })).status).toBe(409)
  })

  it('TC-057 | GET /reports/dashboard trả chỉ số điều hành cho quản lý', async () => {
    const r = await as(ctx.http, 'quanly').get('/reports/dashboard')
    expect(r.status).toBe(200)
    expect(r.body).toMatchObject({ openCases: expect.any(Number), sla: expect.any(Object), byStage: expect.any(Array), byTechnician: expect.any(Array) })
    expect(r.body.reworkRate === null || (r.body.reworkRate >= 0 && r.body.reworkRate <= 1)).toBe(true)
  })

  it('quản lý tạo tài khoản mới, tài khoản đăng nhập được bằng mật khẩu mặc định; khóa xong thì token cũ hết hiệu lực', async () => {
    const created = await as(ctx.http, 'quanly').post('/users', { name: 'KTV Mới', username: 'ktv.moi', role: 'KTV', phone: '0901000099', active: true })
    expect(created.status).toBe(201)
    expect(created.body.password).toBe('')
    const t = as(ctx.http, 'ktv.moi')
    expect((await t.get('/workspace')).status).toBe(200)
    expect(
      (await as(ctx.http, 'quanly').put(`/users/${created.body.id}`, { name: 'KTV Mới', username: 'ktv.moi', role: 'KTV', phone: '', active: false })).status
    ).toBe(200)
    expect((await t.get('/workspace')).status).toBe(401)
  })
})
