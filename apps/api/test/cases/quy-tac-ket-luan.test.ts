import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { as, boot, intake, QC_LAPTOP, resetTokens } from '../support/helpers'

// Gọi thẳng API (bỏ qua giao diện) với dữ liệu sai quy tắc: backend phải tự chặn và không đổi dữ liệu.
let ctx: Awaited<ReturnType<typeof boot>>
beforeAll(async () => {
  resetTokens()
  ctx = await boot()
})
afterAll(async () => {
  await ctx.app.close()
})

const diagnosis = {
  cause: 'Hỏng IC nguồn',
  causeType: 'PHAN_CUNG',
  severity: 'NHE',
  repairable: true,
  plan: 'Thay IC',
  tasks: [{ title: 'Thay IC', minutes: 30 }],
  parts: [] as { partId: string; qty: number }[],
  laborEstimate: 0,
}

// Đưa một phiếu mới tới bước chẩn đoán, dùng lại được cho nhiều kịch bản.
async function toDiagnosing(warranty: string, over: Record<string, unknown> = {}) {
  const c = (await as(ctx.http, 'tiepnhan').post('/cases', intake(over), { 'Idempotency-Key': `r-${Date.now()}-${Math.random()}` })).body
  const p = await as(ctx.http, 'cskh').put(`/cases/${c.id}/precheck`, { version: c.version, warranty, note: 'x' })
  const a = await as(ctx.http, 'dieuphoi').put(`/cases/${c.id}/diagnosis-assignment`, { version: p.body.version, techId: 'u-ktv1' })
  expect(a.status).toBe(200)
  return { id: c.id as string, v: a.body.version as number }
}
async function toReview(warranty: string, over: Record<string, unknown> = {}, d: Record<string, unknown> = {}) {
  const s = await toDiagnosing(warranty, over)
  const r = await as(ctx.http, 'ktv.an').put(`/cases/${s.id}/diagnosis`, { version: s.v, ...diagnosis, ...d })
  expect(r.status, JSON.stringify(r.body)).toBe(200)
  return { id: s.id, v: r.body.version as number }
}
const decide = (s: { id: string; v: number }, decision: string, ruleCode: string) =>
  as(ctx.http, 'cskh').put(`/cases/${s.id}/eligibility`, { version: s.v, decision, ruleCode, reason: 'Kiểm thử' })

describe('Kết luận bảo hành phải khớp bảng D1–D10', () => {
  it.each([
    ['hết hạn, vào nước → miễn phí', 'HET_HAN', 'NUOC_ROI_VO', 'MIEN_PHI', 'D3'],
    ['còn hạn, vào nước → miễn phí', 'CON_HAN', 'NUOC_ROI_VO', 'MIEN_PHI', 'D4'],
    ['mã D99', 'CON_HAN', 'PHAN_CUNG', 'MIEN_PHI', 'D99'],
    ['chưa đủ thông tin (D6) → miễn phí', 'CHUA_DU_THONG_TIN', 'PHAN_CUNG', 'MIEN_PHI', 'D6'],
    ['chưa rõ nguyên nhân (D7) → miễn phí', 'CON_HAN', 'CHUA_XAC_DINH', 'MIEN_PHI', 'D7'],
  ])('422: %s; phiếu giữ nguyên, không lập lệnh sửa chữa', async (_n, warranty, causeType, decision, rule) => {
    const s = await toReview(warranty, {}, { causeType })
    const r = await decide(s, decision, rule)
    expect(r.status).toBe(422)
    const row = await ctx.prisma.warrantyCase.findUnique({ where: { id: s.id }, include: { workOrder: true } })
    expect(row).toMatchObject({ status: 'ELIGIBILITY_REVIEW', version: s.v, workOrder: null })
  })

  it('D2 | backend xét được lần sửa trước của cùng thiết bị (PARAM-01)', async () => {
    const first = await toReview('CON_HAN')
    expect((await decide(first, 'MIEN_PHI', 'D1')).status).toBe(200)
    const get = async () => (await as(ctx.http, 'quanly').get(`/cases/${first.id}`)).body
    let d = await get()
    const step = async (r: Promise<{ status: number; body: unknown }>) => expect((await r).status).toBeLessThan(300)
    await step(as(ctx.http, 'dieuphoi').put(`/cases/${first.id}/repair-assignment`, { version: d.case.version, techId: 'u-ktv1' }))
    d = await get()
    await step(as(ctx.http, 'ktv.an').post(`/cases/${first.id}/repair/start`, { version: d.case.version }))
    for (const t of d.workOrder.tasks) await step(as(ctx.http, 'ktv.an').patch(`/work-orders/${d.workOrder.id}/tasks/${t.id}/toggle`))
    d = await get()
    await step(as(ctx.http, 'ktv.an').post(`/cases/${first.id}/repair/finish`, { version: d.case.version, used: {}, note: '' }))
    d = await get()
    await step(as(ctx.http, 'qc').post(`/cases/${first.id}/qc`, { version: d.case.version, items: QC_LAPTOP, defect: '' }))
    d = await get()
    await step(
      as(ctx.http, 'tiepnhan').post(`/cases/${first.id}/handover`, {
        version: d.case.version,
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
    const { customer, device } = await get()
    const again = {
      customer: { name: customer.name, phone: customer.phone },
      device: { kind: device.kind, brand: device.brand, model: device.model, serial: device.serial },
    }
    const s = await toReview('HET_HAN', again)
    expect((await decide(s, 'MIEN_PHI', 'D2')).status).toBe(200)
    const other = await toReview('HET_HAN')
    expect((await decide(other, 'MIEN_PHI', 'D2')).status).toBe(422)
  })
})

describe('Biên bản chẩn đoán không nhận dữ liệu sai', () => {
  it.each([
    ['số lượng âm', { parts: [{ partId: 'p1', qty: -5 }] }],
    ['số lượng lẻ', { parts: [{ partId: 'p1', qty: 1.5 }] }],
    ['linh kiện không tồn tại', { parts: [{ partId: 'khong-co', qty: 1 }] }],
    ['tiền công âm', { laborEstimate: -1 }],
  ])('422: %s', async (_n, over) => {
    const s = await toDiagnosing('CON_HAN')
    const r = await as(ctx.http, 'ktv.an').put(`/cases/${s.id}/diagnosis`, { version: s.v, ...diagnosis, ...over })
    expect(r.status).toBe(422)
  })
})
