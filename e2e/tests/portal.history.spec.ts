import { expect, test } from '@playwright/test'
import { Api } from '../support/api'
import { PortalPage } from '../support/pages'

// StRS-04: khách xem các lần bảo hành, sửa chữa của thiết bị, linh kiện đã thay và hạn bảo hành sau sửa.
test('StRS-04 | khách thấy hạn bảo hành sau sửa của máy, thiết bị khác nằm ở bảng riêng', async ({ page }) => {
  const api = await Api.create()
  const phone = `094${Date.now().toString().slice(-7)}`
  const c = await api.caseAt('READY_FOR_DELIVERY', phone)
  await api.call('tiepnhan', 'post', `/cases/${c.id}/handover`, {
    version: c.version,
    recipientName: 'Khách E2E',
    recipientPhone: phone,
    relation: 'CHINH_CHU',
    idNote: 'CCCD',
    accessoriesOk: true,
    conditionOk: true,
    inspectionFee: 0,
    signed: true,
  })
  const other = await api.createCase({ phone })

  await new PortalPage(page).lookup(c.code, phone)
  const own = page.getByRole('region', { name: 'Lịch sử thiết bị' })
  await expect(own.getByRole('row').filter({ hasText: c.code })).toContainText(/\d{2}\/\d{2}\/20\d{2}.*\d{2}\/\d{2}\/20\d{2}/)
  await expect(own).not.toContainText(other.code)
  const others = page.getByRole('region', { name: 'Thiết bị khác' })
  await expect(others).toContainText(other.code)
  await others.getByRole('button', { name: 'Xem' }).click()
  await expect(page.getByTestId('case-code')).toHaveText(other.code)
  await expect(own.getByRole('row').filter({ hasText: other.code })).toContainText('—')
  await api.dispose()
})
