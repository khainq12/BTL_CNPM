import { expect, test } from '@playwright/test'
import { Api } from '../support/api'
import { Sidebar, SignInPage } from '../support/pages'

// Cảnh báo chậm trễ (BR-25). Dữ liệu mẫu có hai phiếu quá hạn; API quét cảnh báo ngay khi khởi động.
const MINE = 'CAS-20261106-0041'

test('TC-039 | điều phối chuyển cảnh báo cho quản lý, quản lý ghi kết quả @smoke', async ({ page, browser }) => {
  await new SignInPage(page).loginOk('dieuphoi')
  await new Sidebar(page).link('Cảnh báo').click()
  const row = page.getByRole('listitem').filter({ hasText: MINE }).filter({ hasText: 'Báo lúc' })
  await expect(row).toContainText('Quá hạn')
  await row.getByRole('button', { name: 'Chuyển quản lý' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Chuyển quản lý' }).click()
  await expect(dialog).toContainText('Ghi lý do chuyển quản lý.')
  await dialog.getByLabel('Lý do vượt thẩm quyền').fill('Cần quyết định đổi máy')
  await dialog.getByRole('button', { name: 'Chuyển quản lý' }).click()
  await expect(dialog).toBeHidden()
  await expect(row).toContainText('Chờ quản lý xử lý')
  await expect(row.getByRole('button')).toHaveCount(0)

  const ql = await browser.newPage({ baseURL: 'http://localhost:4173' })
  await new SignInPage(ql).loginOk('quanly')
  await ql.goto('/canh-bao')
  const qlRow = ql.getByRole('listitem').filter({ hasText: MINE }).filter({ hasText: 'Báo lúc' })
  await expect(qlRow).toContainText('Cần quyết định đổi máy')
  await qlRow.getByRole('button', { name: 'Ghi kết quả' }).click()
  await ql.getByRole('dialog').getByLabel('Kết quả xử lý').fill('Đã liên hệ khách, đổi máy')
  await ql.getByRole('dialog').getByRole('button', { name: 'Lưu kết quả' }).click()
  await expect(ql.getByRole('dialog')).toBeHidden()
  await expect(qlRow).toContainText('Đã xử lý')
  await expect(qlRow).toContainText('Đã liên hệ khách, đổi máy')
  await ql.close()
})

test('vai trò không nhận cảnh báo: không có mục menu, mở thẳng đường dẫn bị chặn', async ({ page }) => {
  await new SignInPage(page).loginOk('ktv.an')
  await expect(new Sidebar(page).link('Cảnh báo')).toHaveCount(0)
  await page.goto('/canh-bao')
  await expect(page.getByText(MINE)).toHaveCount(0)
  await expect(page.getByText('Đang mở')).toHaveCount(0)
})

test('báo giá đang chờ khách: thẻ bảo hành hiện lịch nhắc (PARAM-18)', async ({ page }) => {
  const api = await Api.create()
  let c = await api.createCase()
  c = await api.call('cskh', 'put', `/cases/${c.id}/precheck`, { version: c.version, warranty: 'HET_HAN', note: 'E2E' })
  c = await api.call('dieuphoi', 'put', `/cases/${c.id}/diagnosis-assignment`, { version: c.version, techId: 'u-ktv1' })
  c = await api.call('ktv.an', 'put', `/cases/${c.id}/diagnosis`, {
    version: c.version,
    cause: 'Hỏng quạt',
    causeType: 'PHAN_CUNG',
    severity: 'NHE',
    repairable: true,
    plan: 'Thay quạt',
    tasks: [{ title: 'Thay quạt', minutes: 20 }],
    parts: [],
    laborEstimate: 0,
  })
  c = await api.call('cskh', 'put', `/cases/${c.id}/eligibility`, {
    version: c.version,
    decision: 'CO_PHI',
    ruleCode: 'D3',
    reason: 'Hết hạn',
    quote: { items: [], labor: 100_000 },
  })
  await new SignInPage(page).loginOk('cskh')
  await page.goto(`/phieu/${c.id}`)
  await page.getByRole('tab', { name: /Bảo hành/ }).click()
  await expect(page.getByText(/Hệ thống nhắc: lần 1 .* lần 2 .*CSKH gọi lại từ/)).toBeVisible()
  await api.dispose()
})
