import { expect, test } from '@playwright/test'
import { Api } from '../support/api'
import { CasePage, SignInPage } from '../support/pages'

// Kết luận bảo hành trên giao diện phải theo bảng D1–D10, không cho chọn kết luận trái dữ liệu phiếu.

let api: Api
test.beforeAll(async () => {
  api = await Api.create()
})
test.afterAll(async () => {
  await api.dispose()
})

const diagnosis = (over: Record<string, unknown> = {}) => ({
  cause: 'Chất lỏng tràn vào bàn phím',
  causeType: 'NUOC_ROI_VO',
  severity: 'NHE',
  repairable: true,
  plan: 'Thay bàn phím',
  tasks: [{ title: 'Thay bàn phím', minutes: 30 }],
  parts: [],
  laborEstimate: 200_000,
  ...over,
})

async function toReview(warranty: string, over: Record<string, unknown> = {}) {
  let c = await api.createCase()
  c = await api.call('cskh', 'put', `/cases/${c.id}/precheck`, { version: c.version, warranty, note: 'E2E' })
  c = await api.call('dieuphoi', 'put', `/cases/${c.id}/diagnosis-assignment`, { version: c.version, techId: 'u-ktv1' })
  return api.call('ktv.an', 'put', `/cases/${c.id}/diagnosis`, { version: c.version, ...diagnosis(over) })
}

test('máy hết hạn, vào nước: chỉ chọn được D3/D8, không chọn được "Bảo hành miễn phí"', async ({ page }) => {
  const c = await toReview('HET_HAN')
  await new SignInPage(page).loginOk('cskh')
  const cp = new CasePage(page)
  await cp.open(c.id)
  await cp.action('Kết luận bảo hành').click()
  const d = cp.dialog()
  await expect(d.getByLabel('Quy tắc áp dụng').locator('option')).toHaveText([/^D3/, /^D8/])
  await expect(d.getByRole('radio', { name: 'Bảo hành miễn phí' })).toBeDisabled()
  await expect(d.getByRole('radio', { name: 'Sửa có phí' })).toBeChecked()
})

test('D6 | chưa đủ thông tin: phải bổ sung kết quả sơ bộ rồi mới kết luận miễn phí được', async ({ page }) => {
  const c = await toReview('CHUA_DU_THONG_TIN', { causeType: 'PHAN_CUNG', cause: 'Hỏng IC nguồn' })
  await new SignInPage(page).loginOk('cskh')
  const cp = new CasePage(page)
  await cp.open(c.id)
  await cp.action('Kết luận bảo hành').click()
  await expect(cp.dialog()).toContainText('Chưa đủ thông tin để kết luận')
  await expect(cp.dialog().getByRole('radio', { name: 'Bảo hành miễn phí' })).toBeDisabled()
  await cp.dialog().getByRole('button', { name: 'Hủy' }).click()
  await cp.action('Bổ sung kết quả sơ bộ').click()
  await cp.dialog().getByLabel('Kết quả đối chiếu').selectOption('CON_HAN')
  await cp.dialog().getByLabel('Thông tin vừa bổ sung').fill('Khách gửi hóa đơn, còn hạn')
  await cp.dialog().getByRole('button', { name: 'Lưu kết quả' }).click()
  await expect(cp.dialog()).toBeHidden()
  await cp.action('Kết luận bảo hành').click()
  await expect(cp.dialog().getByRole('radio', { name: 'Bảo hành miễn phí' })).toBeChecked()
  await cp.dialog().getByLabel('Lý do, căn cứ').fill('Còn hạn, lỗi phần cứng')
  await cp.dialog().getByRole('button', { name: 'Lưu kết luận' }).click()
  await expect(cp.dialog()).toBeHidden()
  expect((await api.detail(c.id)).case.workOrderId).toBeTruthy()
})

test('D7 TC-028 | chưa rõ nguyên nhân: kỹ thuật viên cập nhật biên bản trên giao diện', async ({ page }) => {
  const c = await toReview('CON_HAN', { causeType: 'CHUA_XAC_DINH', cause: 'Chưa rõ' })
  await new SignInPage(page).loginOk('ktv.an')
  const cp = new CasePage(page)
  await cp.open(c.id)
  await cp.action('Cập nhật biên bản chẩn đoán').click()
  await cp.dialog().getByLabel('Phân loại nguyên nhân').selectOption('PHAN_CUNG')
  await cp.dialog().getByLabel('Nguyên nhân lỗi', { exact: false }).last().fill('Hỏng IC nguồn')
  await cp.dialog().getByRole('button', { name: 'Nộp biên bản' }).click()
  await expect(cp.dialog()).toBeHidden()
  const d = await api.call<{ case: { status: string; diagnosis: { cause: string }; diagnosisHistory: unknown[] } }>('quanly', 'get', `/cases/${c.id}`)
  expect(d.case.diagnosis.cause).toBe('Hỏng IC nguồn')
  expect(d.case.diagnosisHistory).toHaveLength(1)
})
