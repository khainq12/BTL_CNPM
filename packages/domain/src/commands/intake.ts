// Bước 1 – Tiếp nhận tại quầy (TN): tạo phiếu, nhận máy của yêu cầu trực tuyến, đề nghị hủy. BR-01, 02, 03, 30.
import { PARAMS } from '../model/params'
import { vnToday } from '../rules/sla'
import type { Device, Photo, User, WarrantyCase } from '../model/types'
import type { Db } from '../data/db'
import { ApiError } from '../model/errors'
import { audit, clean, expectStatus, need, newApproval, now, onCase, uid } from './_shared'

export type IntakeInput = {
  customerId?: string
  customer: { name: string; phone: string; email?: string }
  deviceId?: string
  device: { kind: 'laptop' | 'pc' | 'printer'; brand: string; model: string; serial: string; purchaseDate?: string }
  symptom: string
  condition: string
  accessories: string[]
  noAccessories: boolean
  photos: Photo[]
}

// Chỉ lộ 3 số cuối điện thoại chủ thiết bị: serial không được dùng để xem thông tin khách khác.
export function serialOwnedMessage(db: Pick<Db, 'customers'>, device: Device) {
  const owner = db.customers.find((x) => x.id === device.customerId)
  return `Serial ${device.serial} đã đăng ký cho khách khác${owner && owner.phone.length >= 7 ? ` (số điện thoại đuôi ${owner.phone.slice(-3)})` : ''}. Kiểm tra lại serial, hoặc tạo phiếu theo số điện thoại của chủ thiết bị.`
}

// Phần chung của biên nhận tại quầy và nhận máy online (BR-02): ảnh, tình trạng, phụ kiện. Trả về dữ liệu đã làm sạch.
function intakeReceipt(d: { condition: string; accessories: string[]; noAccessories: boolean; photos: Photo[] }) {
  if (!d.photos?.length) throw new ApiError(422, 'Cần ít nhất 1 ảnh hiện trạng.')
  const condition = clean(d.condition ?? '')
  if (!condition) throw new ApiError(422, 'Mô tả tình trạng bên ngoài, ghi "Nguyên vẹn" nếu không có vết.')
  const accessories = d.noAccessories ? [] : (d.accessories ?? []).map(clean).filter(Boolean)
  if (!d.noAccessories && !accessories.length) throw new ApiError(422, 'Chọn phụ kiện hoặc "Không có phụ kiện".')
  return { condition, accessories, noAccessories: !!d.noAccessories, photos: d.photos }
}

export function createCase(db: Db, user: User, input: IntakeInput, idempotencyKey: string) {
  need(user, ['TN'])
  // EX-13: gửi lại cùng khóa không tạo phiếu thứ hai. Khóa rỗng không được dùng (sẽ trả nhầm phiếu cũ).
  const key = clean(idempotencyKey ?? '')
  if (!key) throw new ApiError(422, 'Thiếu mã chống gửi trùng. Tải lại trang rồi thử lại.')
  const done = Object.hasOwn(db.idempotency, key) ? db.idempotency[key] : undefined
  if (done) return db.cases.find((c) => c.id === done)!
  const receipt = intakeReceipt(input)
  // QA-DEF-001, 002 và các trường bắt buộc khác: kiểm lại ở service, không chỉ dựa vào form (BR-02, BR-27).
  const serial = clean(input.device.serial).toUpperCase()
  if (!serial) throw new ApiError(422, 'Nhập serial in trên tem thiết bị.')
  const symptom = clean(input.symptom)
  if (!symptom) throw new ApiError(422, 'Nhập lỗi khách mô tả.')
  const name = clean(input.customer.name ?? '')
  if (!name) throw new ApiError(422, 'Nhập họ tên khách.')
  const phone = clean(input.customer.phone ?? '')
  if (!/^0\d{9}$/.test(phone)) throw new ApiError(422, 'Số điện thoại gồm 10 chữ số, bắt đầu bằng 0.')
  const email = clean(input.customer.email ?? '')
  if (email && !/^\S+@\S+\.\S+$/.test(email)) throw new ApiError(422, 'Email chưa đúng định dạng.')
  if (!['laptop', 'pc', 'printer'].includes(input.device.kind)) throw new ApiError(422, 'Chọn loại thiết bị.')
  const brand = clean(input.device.brand ?? '')
  const model = clean(input.device.model ?? '')
  if (!brand || !model) throw new ApiError(422, 'Nhập hãng và model thiết bị.')

  // Khách: có id thì id phải khớp SĐT gửi lên (tránh ghi đè hồ sơ khách khác); không có id thì tìm theo SĐT.
  const byCustomerId = input.customerId ? db.customers.find((x) => x.id === input.customerId) : undefined
  if (byCustomerId && byCustomerId.phone !== phone) throw new ApiError(422, 'Số điện thoại không khớp với khách đã chọn. Tìm lại khách theo số điện thoại.')
  let customer = byCustomerId ?? db.customers.find((x) => x.phone === phone)
  const byId = input.deviceId ? db.devices.find((x) => x.id === input.deviceId) : undefined
  if (byId && byId.serial.toUpperCase() !== serial) throw new ApiError(422, 'Serial không khớp với thiết bị đã chọn. Chọn lại thiết bị hoặc nhập lại serial.')
  let device = byId ?? db.devices.find((x) => x.serial.toUpperCase() === serial)
  // QA-DEF-003: serial đã đăng ký cho khách khác thì chặn, không tạo phiếu lệch chủ sở hữu.
  if (device && device.customerId !== customer?.id) throw new ApiError(422, serialOwnedMessage(db, device))
  if (!customer) {
    customer = { id: uid('c'), name, phone, email: email || undefined }
    db.customers.push(customer)
  } else {
    Object.assign(customer, { name, email: email || customer.email })
  }
  if (!device) {
    device = {
      id: uid('d'),
      customerId: customer.id,
      ...input.device,
      brand,
      model,
      serial,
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
    status: 'RECEIVED',
    customerId: customer.id,
    deviceId: device.id,
    channel: 'QUAY',
    symptom,
    ...receipt,
    createdAt: t,
    receivedAt: t,
    receivedBy: user.id,
    quotes: [],
    reworkCount: 0,
    qc: [],
    sla: { pauses: [] },
    events: [{ at: t, by: user.id, action: 'Tạo phiếu tiếp nhận', to: 'RECEIVED' }],
  }
  db.cases.unshift(c)
  db.idempotency[key] = c.id
  audit(db, user.id, 'PHIEU', c.code, 'Tạo phiếu tiếp nhận (CaseCreated)')
  return c
}

export function acceptOnline(
  db: Db,
  user: User,
  id: string,
  v: number,
  d: { condition: string; accessories: string[]; noAccessories: boolean; photos: Photo[] }
) {
  need(user, ['TN'])
  return onCase(db, user, id, v, 'Nhận máy, lập biên nhận', (c) => {
    expectStatus(c, 'PENDING_ACCEPT')
    Object.assign(c, intakeReceipt(d), { receivedAt: now(), receivedBy: user.id })
    return { to: 'RECEIVED' }
  })
}

export function requestCancel(db: Db, user: User, id: string, v: number, reason: string) {
  need(user, ['TN', 'CSKH'])
  return onCase(db, user, id, v, 'Đề nghị hủy phiếu', (c, db) => {
    expectStatus(c, 'RECEIVED')
    if (c.pendingApprovalId) throw new ApiError(422, 'Phiếu đang có đề nghị chờ quản lý duyệt.')
    const text = clean(reason ?? '')
    if (!text) throw new ApiError(422, 'Ghi lý do hủy (BR-30).')
    const ap = newApproval(db, user, 'HUY_HO_SO', { caseId: c.id, title: `Hủy phiếu ${c.code}`, detail: text })
    c.pendingApprovalId = ap.id
    return { note: text }
  })
}
