// Bước 0 – Khách gửi yêu cầu trực tuyến trên cổng khách hàng (DRAFT → PENDING_ACCEPT).
import { PARAMS } from '../model/params'
import { vnToday } from '../rules/sla'
import type { WarrantyCase } from '../model/types'
import type { Db } from '../data/db'
import { ApiError } from '../model/errors'
import { audit, clean, now, uid } from './_shared'

// Khách chưa đăng nhập nên người tạo ghi là 'khach'. Biên nhận (ảnh, tình trạng, phụ kiện) lập khi khách
// mang máy tới quầy (acceptOnline).

export type OnlineRequestInput = {
  customer: { name: string; phone: string; email?: string }
  device: { kind: 'laptop' | 'pc' | 'printer'; brand: string; model: string; serial: string; purchaseDate?: string }
  symptom: string
}

export function createOnlineRequest(db: Db, input: OnlineRequestInput, idempotencyKey: string) {
  const key = clean(idempotencyKey ?? '')
  if (!key) throw new ApiError(422, 'Thiếu mã chống gửi trùng. Tải lại trang rồi thử lại.')
  const done = Object.hasOwn(db.idempotency, key) ? db.idempotency[key] : undefined
  if (done) return db.cases.find((c) => c.id === done)!
  const name = clean(input?.customer?.name ?? '')
  if (!name) throw new ApiError(422, 'Nhập họ tên.')
  const phone = clean(input?.customer?.phone ?? '')
  if (!/^0\d{9}$/.test(phone)) throw new ApiError(422, 'Số điện thoại gồm 10 chữ số, bắt đầu bằng 0.')
  const email = clean(input?.customer?.email ?? '')
  if (email && !/^\S+@\S+\.\S+$/.test(email)) throw new ApiError(422, 'Email chưa đúng định dạng.')
  const serial = clean(input?.device?.serial ?? '').toUpperCase()
  if (!serial) throw new ApiError(422, 'Nhập serial in trên tem thiết bị.')
  if (!['laptop', 'pc', 'printer'].includes(input?.device?.kind)) throw new ApiError(422, 'Chọn loại thiết bị.')
  const brand = clean(input.device.brand ?? '')
  const model = clean(input.device.model ?? '')
  if (!brand || !model) throw new ApiError(422, 'Nhập hãng và model thiết bị.')
  const symptom = clean(input.symptom ?? '')
  if (!symptom) throw new ApiError(422, 'Mô tả lỗi của thiết bị.')
  let customer = db.customers.find((x) => x.phone === phone)
  let device = db.devices.find((x) => x.serial.toUpperCase() === serial)
  // Không gộp thiết bị của người khác vào yêu cầu (QA-DEF-003). Không nêu chủ sở hữu cho người chưa xác thực.
  if (device && device.customerId !== customer?.id)
    throw new ApiError(422, 'Serial này đã đăng ký với số điện thoại khác. Vui lòng gọi tổng đài hoặc mang máy tới quầy để được hỗ trợ.')
  if (!customer) {
    customer = { id: uid('c'), name, phone, email: email || undefined }
    db.customers.push(customer)
  }
  if (!device) {
    device = {
      id: uid('d'),
      customerId: customer.id,
      kind: input.device.kind,
      brand,
      model,
      serial,
      purchaseDate: input.device.purchaseDate || undefined,
      warrantyMonths: PARAMS.defaultWarrantyMonths,
      policyCode: 'BH-TC-2026',
    }
    db.devices.push(device)
  }
  db.counters.case += 1
  const t = now()
  const c: WarrantyCase = {
    id: uid('k'),
    code: `CAS-${vnToday().replace(/-/g, '')}-${String(db.counters.case).padStart(4, '0')}`,
    version: 1,
    status: 'PENDING_ACCEPT',
    customerId: customer.id,
    deviceId: device.id,
    channel: 'ONLINE',
    symptom,
    condition: '',
    accessories: [],
    noAccessories: false,
    photos: [],
    createdAt: t,
    quotes: [],
    reworkCount: 0,
    qc: [],
    sla: { pauses: [] },
    events: [{ at: t, by: 'khach', action: 'Khách gửi yêu cầu trực tuyến', from: 'DRAFT', to: 'PENDING_ACCEPT' }],
  }
  db.cases.unshift(c)
  db.idempotency[key] = c.id
  audit(db, 'khach', 'PHIEU', c.code, 'Khách gửi yêu cầu trực tuyến (CaseCreated)')
  return c
}
