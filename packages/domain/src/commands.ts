import { PARAMS } from './params'
import { availableQty, missingQty, purchaseOpenQty, toOrderQty } from './parts'
import { currentPlan, openChange } from './plan-change'
import { allowedDecisions, applicableRules, DECISION_RULES, QC_CHECKLIST, ruleFacts } from './rules'
import { openPause, vnToday } from './sla'
import { CASE_STATUS, isTransition } from './statuses'
import type {
  Approval,
  ApprovalType,
  AuditEntry,
  CaseStatus,
  Device,
  Diagnosis,
  EligibilityDecision,
  Handover,
  Photo,
  PlanChange,
  QcItem,
  Quote,
  Role,
  User,
  WarrantyCase,
  WarrantyCheck,
  WorkOrder,
} from './types'
import type { Db } from './db'
import { ApiError } from './errors'

// Lớp gọi "API". Mỗi hàm tương ứng một endpoint REST dự kiến của TV4 (ghi ở comment).
// Quy tắc nghiệp vụ được kiểm tra lại ở đây, không chỉ dựa vào việc ẩn nút trên giao diện (BR-27, AT-14).

const now = () => new Date().toISOString()
// randomUUID chỉ có trong secure context (https/localhost); trang mở qua http thường thì dùng Math.random.
const rand = () =>
  globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID().replace(/-/g, '') : Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)
const uid = (p: string) => `${p}-${rand().slice(0, 12)}`

function need(user: User, roles: Role[]) {
  if (!roles.includes(user.role)) throw new ApiError(403, 'Tài khoản của bạn không có quyền thực hiện thao tác này.')
}

function audit(db: Db, by: string, entity: AuditEntry['entity'], ref: string, action: string, detail?: string) {
  db.audit.unshift({ id: uid('log'), at: now(), by, entity, ref, action, detail })
}

function findCase(db: Db, id: string) {
  const c = db.cases.find((x) => x.id === id)
  if (!c) throw new ApiError(404, 'Không tìm thấy phiếu. Phiếu có thể đã bị hủy.')
  return c
}

function findWo(db: Db, id?: string) {
  const w = db.workOrders.find((x) => x.id === id)
  if (!w) throw new ApiError(404, 'Không tìm thấy lệnh sửa chữa.')
  return w
}

// Mọi thay đổi trên phiếu đi qua đây: kiểm tra phiên bản (EX-14), tăng version, ghi lịch sử và audit (BR-28).
function onCase(db: Db, user: User, caseId: string, version: number, action: string, fn: (c: WarrantyCase, db: Db) => StepResult) {
  const c = findCase(db, caseId)
  if (c.version !== version) throw new ApiError(409, `Phiếu ${c.code} vừa được người khác cập nhật. Tải lại để xem thay đổi mới nhất trước khi thao tác tiếp.`)
  const from = c.status
  const r = fn(c, db) || {}
  if (r.to) setStatus(c, r.to)
  c.version += 1
  c.events.push({ at: now(), by: user.id, action, from: r.to ? from : undefined, to: r.to, note: r.note })
  audit(db, user.id, 'PHIEU', c.code, action, r.to ? `${CASE_STATUS[from].label} → ${CASE_STATUS[r.to].label}${r.note ? ` · ${r.note}` : ''}` : r.note)
  if (r.next) {
    const mid = c.status
    setStatus(c, r.next.to)
    c.events.push({ at: now(), by: user.id, action: r.next.action, from: mid, to: r.next.to })
    audit(db, user.id, 'PHIEU', c.code, r.next.action, `${CASE_STATUS[mid].label} → ${CASE_STATUS[r.next.to].label}`)
  }
  return c
}

// Kết quả một lệnh: chuyển sang trạng thái nào; "next" là bước hệ thống tự đi tiếp (vẫn phải có trong bảng 6.2).
type StepResult = { to?: CaseStatus; note?: string; next?: { to: CaseStatus; action: string } } | void

// Chỗ duy nhất đổi trạng thái phiếu: chỉ nhận bước chuyển có trong bảng 6.2 (statuses.ts).
function setStatus(c: WarrantyCase, to: CaseStatus) {
  if (!isTransition(c.status, to)) throw new ApiError(422, `Không được chuyển từ "${CASE_STATUS[c.status].label}" sang "${CASE_STATUS[to].label}".`)
  c.status = to
}

function expectStatus(c: WarrantyCase, ...s: CaseStatus[]) {
  if (!s.includes(c.status)) throw new ApiError(422, `Phiếu đang ở trạng thái "${CASE_STATUS[c.status].label}", không thực hiện được thao tác này.`)
}

function newApproval(db: Db, user: User, type: ApprovalType, a: Partial<Approval> & { title: string; detail: string }) {
  const ap: Approval = { id: uid('ap'), type, requestedBy: user.id, requestedAt: now(), status: 'CHO_DUYET', ...a }
  db.approvals.unshift(ap)
  return ap
}

function endPause(c: WarrantyCase, reason: 'CHO_LINH_KIEN' | 'CHO_XAC_NHAN_GIA') {
  const p = openPause(c, reason)
  if (p) p.end = now()
}

// ---------- Phiên đăng nhập (POST /auth/login) ----------
// Việc so mật khẩu do lớp gọi làm (bản chạy thử: so chuỗi; backend: bcrypt, NFR-01). Ở đây chỉ áp quy tắc và ghi nhật ký.

export function findLoginUser(db: Db, username: string) {
  return db.users.find(
    (x) =>
      x.username.toLowerCase() ===
      String(username ?? '')
        .trim()
        .toLowerCase()
  )
}

// Sai tên đăng nhập và sai mật khẩu cho cùng một thông báo để không lộ tài khoản có tồn tại hay không.
export function recordLogin(db: Db, u: User | undefined, passwordOk: boolean) {
  if (!u || !passwordOk) throw new ApiError(401, 'Tên đăng nhập hoặc mật khẩu không đúng.')
  if (!u.active) throw new ApiError(403, 'Tài khoản đã bị khóa. Liên hệ quản lý để mở lại.')
  audit(db, u.id, 'PHIEN', u.username, 'Đăng nhập')
  return u
}

export function logAudit(db: Db, user: User, action: string) {
  audit(db, user.id, 'PHIEN', user.username, action)
}

// Mật khẩu mới: tối thiểu 8 ký tự, có chữ và số (NFR-01). Lớp gọi lưu mật khẩu sau khi hàm này không báo lỗi.
export function changePassword(db: Db, user: User, currentOk: boolean, next: string) {
  const u = db.users.find((x) => x.id === user.id)
  if (!u) throw new ApiError(401, 'Phiên đăng nhập không hợp lệ.')
  if (!currentOk) throw new ApiError(422, 'Mật khẩu hiện tại không đúng.')
  if (typeof next !== 'string' || next.length < 8 || !/[A-Za-z]/.test(next) || !/\d/.test(next))
    throw new ApiError(422, 'Mật khẩu mới tối thiểu 8 ký tự, gồm cả chữ và số.')
  audit(db, user.id, 'TAI_KHOAN', u.username, 'Đổi mật khẩu')
  return u
}

// ---------- Tiếp nhận (POST /cases) ----------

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

// Bỏ khoảng trắng hai đầu và ký tự vô hình (zero-width), để chuỗi "trông trống" bị coi là trống.
const clean = (s: string) => s.replace(/[\u200B-\u200D\u2060\uFEFF]/g, '').trim()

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

// ---------- Yêu cầu trực tuyến từ Customer Portal (DRAFT → PENDING_ACCEPT, TV7) ----------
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

// ---------- Kiểm tra sơ bộ (CSKH) ----------

export function savePrecheck(db: Db, user: User, id: string, v: number, d: { warranty: WarrantyCheck; note: string }) {
  need(user, ['CSKH'])
  return onCase(db, user, id, v, 'Ghi kết quả kiểm tra sơ bộ', (c) => {
    expectStatus(c, 'RECEIVED', 'PRECHECK', 'ELIGIBILITY_REVIEW')
    if (c.status === 'ELIGIBILITY_REVIEW') {
      // D6: chưa đủ thông tin thì bổ sung kết quả đối chiếu rồi mới kết luận (BR-06).
      if (c.precheck?.warranty !== 'CHUA_DU_THONG_TIN') throw new ApiError(422, 'Chỉ cập nhật kiểm tra sơ bộ khi phiếu chưa đủ thông tin (D6).')
      if (!clean(d.note ?? '')) throw new ApiError(422, 'Ghi thông tin vừa bổ sung.')
      resetConclusion(c)
    }
    c.precheck = { ...d, by: user.id, at: now() }
    return { to: c.status === 'RECEIVED' ? 'PRECHECK' : undefined, note: d.note }
  })
}

export function requestInfo(db: Db, user: User, id: string, v: number, reason: string) {
  need(user, ['CSKH'])
  return onCase(db, user, id, v, 'Yêu cầu khách bổ sung thông tin', (c) => {
    expectStatus(c, 'PRECHECK')
    const text = clean(reason ?? '')
    if (!text) throw new ApiError(422, 'Ghi thông tin khách cần bổ sung.')
    c.infoRequest = text
    return { to: 'WAITING_INFORMATION', note: text }
  })
}

export function infoSupplied(db: Db, user: User, id: string, v: number, note: string) {
  need(user, ['CSKH'])
  return onCase(db, user, id, v, 'Khách đã bổ sung thông tin', (c) => {
    expectStatus(c, 'WAITING_INFORMATION')
    c.infoRequest = undefined
    return { to: 'PRECHECK', note }
  })
}

// ---------- Điều phối (DP) ----------

export function assignDiagnosis(db: Db, user: User, id: string, v: number, techId: string, reason?: string) {
  need(user, ['DP'])
  return onCase(db, user, id, v, reason ? 'Đổi kỹ thuật viên chẩn đoán' : 'Phân công chẩn đoán', (c, db) => {
    expectStatus(c, 'PRECHECK', 'DIAGNOSING')
    if (!c.precheck) throw new ApiError(422, 'CSKH chưa ghi kết quả kiểm tra sơ bộ.')
    if (c.status === 'DIAGNOSING' && !reason?.trim()) throw new ApiError(422, 'Đổi người phụ trách phải ghi lý do (BR-11).')
    const tech = db.users.find((u) => u.id === techId && u.role === 'KTV' && u.active)
    if (!tech) throw new ApiError(422, 'Kỹ thuật viên không hợp lệ.')
    const old = c.diagnosisTechId
    c.diagnosisTechId = techId
    return { to: c.status === 'PRECHECK' ? 'DIAGNOSING' : undefined, note: reason ? `${nameOf(db, old)} → ${tech.name}: ${reason}` : `Giao ${tech.name}` }
  })
}

export function nameOf(db: Db, id?: string) {
  return db.users.find((u) => u.id === id)?.name ?? '—'
}

export function assignRepair(db: Db, user: User, caseId: string, v: number, techId: string, reason?: string) {
  need(user, ['DP'])
  return onCase(db, user, caseId, v, reason ? 'Đổi kỹ thuật viên sửa chữa' : 'Phân công sửa chữa', (c, db) => {
    expectStatus(c, 'READY_TO_REPAIR', 'ASSIGNED', 'IN_REPAIR', 'REWORK')
    const w = findWo(db, c.workOrderId)
    const tech = db.users.find((u) => u.id === techId && u.role === 'KTV' && u.active)
    if (!tech) throw new ApiError(422, 'Kỹ thuật viên không hợp lệ.')
    if (w.technicianId && !reason?.trim()) throw new ApiError(422, 'Đổi người phụ trách phải ghi lý do (BR-11).')
    w.assignHistory.push({ from: w.technicianId, to: techId, reason, by: user.id, at: now() })
    const old = w.technicianId
    w.technicianId = techId
    return {
      to: c.status === 'READY_TO_REPAIR' ? 'ASSIGNED' : undefined,
      note: old ? `${nameOf(db, old)} → ${tech.name}: ${reason}` : `Giao ${tech.name} (${w.code})`,
    }
  })
}

// ---------- Kỹ thuật viên ----------

// Công việc, linh kiện, tiền công của phương án sửa. Số âm, số lẻ hoặc linh kiện lạ làm sai báo giá và tồn kho.
function validatePlan(db: Db, d: { tasks: { title: string; minutes: number }[]; parts: { partId: string; qty: number }[]; labor: number }) {
  const tasks = d.tasks.map((t) => ({ title: clean(t.title ?? ''), minutes: t.minutes }))
  if (tasks.some((t) => !t.title)) throw new ApiError(422, 'Tên công việc không được để trống.')
  if (tasks.some((t) => !Number.isSafeInteger(t.minutes) || t.minutes < 0)) throw new ApiError(422, 'Thời gian dự kiến của công việc không hợp lệ.')
  if (d.parts.some((p) => !db.parts.some((x) => x.id === p.partId))) throw new ApiError(422, 'Linh kiện không có trong danh mục kho.')
  if (d.parts.some((p) => !Number.isSafeInteger(p.qty) || p.qty < 1)) throw new ApiError(422, 'Số lượng linh kiện phải là số nguyên từ 1 trở lên.')
  if (new Set(d.parts.map((p) => p.partId)).size !== d.parts.length) throw new ApiError(422, 'Một linh kiện chỉ khai một dòng. Gộp số lượng lại.')
  if (!Number.isFinite(d.labor) || d.labor < 0) throw new ApiError(422, 'Tiền công không được âm.')
  return tasks
}

// Dữ liệu căn cứ đổi thì kết luận hoặc phê duyệt ngoại lệ trước đó không còn giá trị.
function resetConclusion(c: WarrantyCase) {
  if (c.quotes.at(-1)?.status === 'DA_DUYET') throw new ApiError(422, 'Báo giá đã được quản lý duyệt. Gửi khách hoặc kết luận lại trước khi đổi căn cứ.')
  c.eligibility = undefined
}

export function submitDiagnosis(db: Db, user: User, id: string, v: number, d: Omit<Diagnosis, 'by' | 'at'>) {
  need(user, ['KTV'])
  const updating = findCase(db, id).status === 'ELIGIBILITY_REVIEW'
  return onCase(db, user, id, v, updating ? 'Cập nhật biên bản chẩn đoán' : 'Nộp biên bản chẩn đoán', (c, db) => {
    expectStatus(c, 'DIAGNOSING', 'ELIGIBILITY_REVIEW')
    if (c.diagnosisTechId !== user.id) throw new ApiError(403, 'Phiếu này được giao cho kỹ thuật viên khác.')
    const cause = clean(d.cause ?? '')
    if (!cause) throw new ApiError(422, 'Nhập nguyên nhân lỗi trước khi lưu.')
    if (d.repairable && d.tasks.length === 0) throw new ApiError(422, 'Phương án sửa cần ít nhất 1 công việc.')
    const parts = d.repairable ? d.parts : []
    const tasks = validatePlan(db, { tasks: d.repairable ? d.tasks : [], parts, labor: d.laborEstimate })
    if (c.status === 'ELIGIBILITY_REVIEW') {
      // D7: chưa xác định nguyên nhân thì kiểm tra tiếp và nộp lại, giữ biên bản cũ (BR-06).
      if (c.diagnosis?.causeType !== 'CHUA_XAC_DINH') throw new ApiError(422, 'Chỉ cập nhật biên bản khi chưa xác định nguyên nhân (D7).')
      resetConclusion(c)
      ;(c.diagnosisHistory ??= []).push({ ...c.diagnosis, replacedAt: now() })
    }
    c.diagnosis = { ...d, cause, tasks, parts, by: user.id, at: now() }
    return { to: c.status === 'DIAGNOSING' ? 'ELIGIBILITY_REVIEW' : undefined, note: cause }
  })
}

function createWorkOrder(db: Db, user: User, c: WarrantyCase) {
  const d = c.diagnosis!
  db.counters.wo += 1
  const w: WorkOrder = {
    id: uid('w'),
    code: `WO-${String(db.counters.wo).padStart(4, '0')}`,
    caseId: c.id,
    tasks: d.tasks.map((t, i) => ({ id: `${c.id}-t${i}-${Date.now()}`, title: t.title, minutes: t.minutes, done: false })),
    parts: d.parts.map((p) => ({ partId: p.partId, qty: p.qty, reserved: 0, issued: 0, used: 0, returnPending: 0, returned: 0 })),
    assignHistory: [],
    logs: [],
    createdAt: now(),
  }
  db.workOrders.push(w)
  c.workOrderId = w.id
  c.sla.planConfirmedAt = now()
  audit(db, user.id, 'WO', w.code, `Lập lệnh sửa chữa cho ${c.code}`)
  // Không cần linh kiện thì hệ thống đi tiếp ngay (bảng 6.2: WO_CREATED → READY_TO_REPAIR).
  const next = w.parts.length === 0 ? { to: 'READY_TO_REPAIR' as const, action: 'Không cần linh kiện, sẵn sàng sửa' } : undefined
  return { to: 'WO_CREATED' as const, next }
}

// ---------- Xét điều kiện bảo hành, báo giá (CSKH) ----------

export type QuoteInput = { items: Quote['items']; labor: number }

// Báo giá hợp lệ (BR-07): không cho số âm, số lượng lẻ hay tổng 0 để lách ngưỡng quản lý duyệt. Trả về báo giá đã làm sạch.
function validateQuote(q: QuoteInput | undefined, what = 'Báo giá') {
  if (!q || !Array.isArray(q.items)) throw new ApiError(422, `${what} chưa có hạng mục.`)
  const items = q.items.map((i) => ({ ...i, label: clean(String(i.label ?? '')) }))
  if (items.some((i) => !i.label)) throw new ApiError(422, `Hạng mục ${what.toLowerCase()} không được để trống tên (xóa dòng thừa nếu không dùng).`)
  if (items.some((i) => !Number.isSafeInteger(i.qty) || i.qty < 1)) throw new ApiError(422, 'Số lượng mỗi hạng mục phải là số nguyên từ 1 trở lên.')
  if (items.some((i) => !Number.isFinite(i.unitPrice) || i.unitPrice < 0)) throw new ApiError(422, 'Đơn giá không được âm.')
  if (!Number.isFinite(q.labor) || q.labor < 0) throw new ApiError(422, 'Tiền công không được âm.')
  if (items.length + (q.labor > 0 ? 1 : 0) === 0) throw new ApiError(422, `${what} chưa có hạng mục.`)
  const total = items.reduce((s, i) => s + i.qty * i.unitPrice, 0) + q.labor
  if (!Number.isFinite(total) || total <= 0) throw new ApiError(422, `Tổng ${what.toLowerCase()} phải lớn hơn 0.`)
  return { items, labor: q.labor, total }
}

export function decideEligibility(
  db: Db,
  user: User,
  id: string,
  v: number,
  d: { decision: EligibilityDecision; ruleCode: string; reason: string; quote?: QuoteInput }
) {
  need(user, ['CSKH'])
  return onCase(db, user, id, v, 'Kết luận điều kiện bảo hành', (c, db) => {
    expectStatus(c, 'ELIGIBILITY_REVIEW')
    if (!c.diagnosis) throw new ApiError(422, 'Chưa có biên bản chẩn đoán. Không kết luận bảo hành khi chưa rõ nguyên nhân lỗi (C03).')
    if (!d.reason.trim()) throw new ApiError(422, 'Ghi lý do kết luận (BR-05).')
    const exceptionApproved = c.eligibility?.exceptionApproved
    // Mã quy tắc phải có trong bảng D1–D10, khớp dữ liệu phiếu, và kết luận phải khớp mã quy tắc (BR-05, BR-06, DEF-PRE-02).
    const rules = applicableRules(ruleFacts(db.cases, c))
    if (!DECISION_RULES.some((r) => r.code === d.ruleCode)) throw new ApiError(422, 'Mã quy tắc không có trong bảng quyết định D1–D10.')
    if (!c.diagnosis.repairable && d.decision !== 'KHONG_SUA')
      throw new ApiError(422, 'Kỹ thuật viên kết luận không sửa được (D10): chỉ chọn "Không sửa, trả thiết bị".')
    if (!rules.includes(d.ruleCode))
      throw new ApiError(422, `Quy tắc ${d.ruleCode} không khớp kết quả kiểm tra sơ bộ và chẩn đoán của phiếu. Quy tắc phù hợp: ${rules.join(', ')}.`)
    if (!allowedDecisions(c.diagnosis.repairable, exceptionApproved, d.ruleCode).includes(d.decision))
      throw new ApiError(
        422,
        exceptionApproved !== undefined
          ? 'Kết luận này không áp dụng được sau kết quả xét ngoại lệ của quản lý.'
          : d.ruleCode === 'D6'
            ? 'Chưa đủ thông tin (D6): bổ sung kết quả kiểm tra sơ bộ trước khi kết luận.'
            : d.ruleCode === 'D7'
              ? 'Chưa xác định nguyên nhân (D7): kỹ thuật viên kiểm tra tiếp trước khi kết luận.'
              : `Kết luận không khớp quy tắc ${d.ruleCode}. Muốn làm khác bảng quyết định thì gửi đề nghị ngoại lệ.`
      )
    c.eligibility = { decision: d.decision, ruleCode: d.ruleCode, reason: d.reason, policyCode: 'BH-TC-2026', exceptionApproved, by: user.id, at: now() }
    const note = `${d.ruleCode}: ${d.reason}`
    switch (d.decision) {
      case 'MIEN_PHI':
        return { ...createWorkOrder(db, user, c), note }
      case 'KHONG_SUA':
        return { to: 'RETURN_PENDING', note }
      case 'NGOAI_LE': {
        const ap = newApproval(db, user, 'NGOAI_LE_BH', { caseId: c.id, title: `Ngoại lệ bảo hành ${c.code}`, detail: d.reason })
        c.pendingApprovalId = ap.id
        return { to: 'WAITING_APPROVAL', note }
      }
      case 'CO_PHI': {
        const { items, labor, total } = validateQuote(d.quote)
        const over = total > PARAMS.quoteApprovalThreshold
        const q: Quote = {
          version: c.quotes.length + 1,
          items,
          labor,
          total,
          status: over ? 'CHO_DUYET' : 'DA_GUI',
          createdBy: user.id,
          createdAt: now(),
          sentAt: over ? undefined : now(),
        }
        c.quotes.push(q)
        if (over) {
          const ap = newApproval(db, user, 'BAO_GIA', {
            caseId: c.id,
            title: `Báo giá ${total.toLocaleString('vi-VN')} đ vượt ngưỡng ${PARAMS.quoteApprovalThreshold.toLocaleString('vi-VN')} đ`,
            detail: `${c.code}. ${d.reason}`,
          })
          c.pendingApprovalId = ap.id
          return { to: 'WAITING_APPROVAL', note: `${note}. Báo giá v${q.version} chờ quản lý duyệt (BR-07).` }
        }
        return { to: 'QUOTED', note: `${note}. Đã gửi báo giá v${q.version} cho khách.` }
      }
    }
  })
}

export function sendApprovedQuote(db: Db, user: User, id: string, v: number) {
  need(user, ['CSKH'])
  return onCase(db, user, id, v, 'Gửi báo giá đã duyệt cho khách', (c) => {
    expectStatus(c, 'ELIGIBILITY_REVIEW')
    const q = c.quotes.at(-1)
    if (q?.status !== 'DA_DUYET') throw new ApiError(422, 'Chưa có báo giá đã được quản lý duyệt.')
    q.status = 'DA_GUI'
    q.sentAt = now()
    return { to: 'QUOTED' }
  })
}

export function recordQuoteResponse(db: Db, user: User, id: string, v: number, d: { accepted: boolean; method: string; note: string }) {
  need(user, ['CSKH'])
  return onCase(db, user, id, v, d.accepted ? 'Khách đồng ý báo giá' : 'Khách từ chối báo giá', (c, db) => {
    expectStatus(c, 'QUOTED')
    const q = c.quotes.at(-1)!
    if (!d.method) throw new ApiError(422, 'Chọn phương thức khách xác nhận (C08).')
    q.status = d.accepted ? 'KHACH_DONG_Y' : 'KHACH_TU_CHOI'
    q.confirmMethod = d.method
    q.confirmNote = d.note
    q.respondedAt = now()
    if (!d.accepted) return { to: 'RETURN_PENDING', note: `${d.method}. ${d.note}` }
    return { ...createWorkOrder(db, user, c), note: `Báo giá v${q.version} · ${d.method}` }
  })
}

export function confirmReturn(db: Db, user: User, id: string, v: number, d: { text: string; feeAgreed: boolean }) {
  need(user, ['CSKH'])
  return onCase(db, user, id, v, 'Kết luận trả thiết bị không sửa', (c) => {
    expectStatus(c, 'RETURN_PENDING')
    if (!d.text.trim()) throw new ApiError(422, 'Ghi kết luận không sửa (BR-23).')
    c.returnConclusion = { ...d, by: user.id, at: now() }
    c.readyAt = now()
    return { to: 'READY_FOR_DELIVERY', note: d.text }
  })
}

// ---------- Kho ----------

function onWo(db: Db, user: User, woId: string, action: string, fn: (w: WorkOrder, c: WarrantyCase, db: Db) => { to?: CaseStatus; note?: string } | void) {
  const w = findWo(db, woId)
  const c = findCase(db, w.caseId)
  const from = c.status
  const r = fn(w, c, db) || {}
  if (r.to && r.to !== from) {
    setStatus(c, r.to)
    c.version += 1
    c.events.push({ at: now(), by: user.id, action, from, to: r.to, note: r.note })
  } else if (r.note) {
    c.version += 1
    c.events.push({ at: now(), by: user.id, action, note: r.note })
  }
  audit(db, user.id, 'WO', w.code, action, r.note)
}

function allReserved(w: WorkOrder) {
  return w.parts.every((p) => missingQty(p) === 0)
}

export function reserveParts(db: Db, user: User, woId: string) {
  need(user, ['KHO'])
  return onWo(db, user, woId, 'Giữ linh kiện cho lệnh sửa chữa', (w, c, db) => {
    if (!['WO_CREATED', 'WAITING_PARTS', 'READY_TO_REPAIR', 'ASSIGNED', 'IN_REPAIR', 'REWORK'].includes(c.status))
      throw new ApiError(422, 'Phiếu không ở bước chuẩn bị linh kiện.')
    const notes: string[] = []
    for (const line of w.parts) {
      const missing = missingQty(line)
      if (missing <= 0) continue
      const take = Math.min(missing, availableQty(db, line.partId)) // BR-14: không giữ vượt số lượng khả dụng
      if (take <= 0) continue
      const part = db.parts.find((x) => x.id === line.partId)!
      part.reserved += take
      line.reserved += take
      db.stockMoves.unshift({ id: uid('s'), at: now(), by: user.id, type: 'GIU', partId: line.partId, qty: take, woCode: w.code })
      notes.push(`${part.name} × ${take}`)
    }
    if (!notes.length) {
      const missing = w.parts.filter((l) => missingQty(l) > 0)
      throw new ApiError(
        422,
        !missing.length
          ? 'Lệnh sửa chữa đã giữ đủ linh kiện.'
          : missing.every((l) => toOrderQty(db, w, l) === 0)
            ? 'Chưa có hàng để giữ. Phần thiếu đã có đề nghị mua, chờ hàng về rồi giữ.'
            : 'Không còn linh kiện khả dụng để giữ. Dùng "Báo thiếu linh kiện".'
      )
    }
    if (allReserved(w) && (c.status === 'WO_CREATED' || c.status === 'WAITING_PARTS')) {
      endPause(c, 'CHO_LINH_KIEN')
      return { to: 'READY_TO_REPAIR', note: `Đã giữ: ${notes.join(', ')}` }
    }
    // Linh kiện bổ sung khi đổi phương án đã về đủ: thôi tạm dừng, phiếu vẫn đang sửa.
    if (allReserved(w) && c.status === 'IN_REPAIR') endPause(c, 'CHO_LINH_KIEN')
    return { note: `Đã giữ: ${notes.join(', ')}` }
  })
}

export function markShortage(db: Db, user: User, woId: string, note: string) {
  need(user, ['KHO'])
  return onWo(db, user, woId, 'Báo thiếu linh kiện', (w, c, db) => {
    // Báo thiếu được khi: chuẩn bị linh kiện; đang chờ linh kiện mà cần mua thêm (đề nghị cũ bị từ chối, hoặc hàng về
    // đã giữ cho lệnh khác); đang sửa mà đổi phương án thêm linh kiện (BR-12, phiếu giữ nguyên "Đang sửa").
    if (!['WO_CREATED', 'WAITING_PARTS', 'IN_REPAIR'].includes(c.status))
      throw new ApiError(422, 'Chỉ báo thiếu khi lệnh sửa chữa đang chuẩn bị linh kiện, đang chờ linh kiện hoặc đang sửa.')
    // Chỉ đề nghị mua phần không có sẵn trong kho và chưa có đề nghị mua đang chờ. Tính hết trước khi tạo đề nghị.
    const short = w.parts.map((l) => ({ l, qty: toOrderQty(db, w, l) })).filter((x) => x.qty > 0)
    if (!short.length) {
      const missing = w.parts.filter((l) => missingQty(l) > 0)
      throw new ApiError(
        422,
        !missing.length
          ? 'Lệnh sửa chữa đã đủ linh kiện.'
          : missing.some((l) => availableQty(db, l.partId) > 0)
            ? 'Kho còn hàng cho phần thiếu. Dùng "Giữ linh kiện khả dụng".'
            : 'Đã gửi đề nghị mua đủ phần thiếu, đang chờ linh kiện về.'
      )
    }
    for (const { l, qty } of short) {
      const part = db.parts.find((x) => x.id === l.partId)!
      newApproval(db, user, 'MUA_LINH_KIEN', {
        partId: l.partId,
        qty,
        woId: w.id,
        title: `Đề nghị mua ${part.name}`,
        detail: `${w.code} thiếu ${qty} ${part.unit}. ${note}`,
      })
    }
    // Đang chờ sẵn thì không mở thêm khoảng tạm dừng: báo thiếu lại không kéo dài giới hạn 3 ngày (PARAM-17).
    if (!openPause(c, 'CHO_LINH_KIEN')) c.sla.pauses.push({ reason: 'CHO_LINH_KIEN', start: now() })
    return { to: c.status === 'WO_CREATED' ? 'WAITING_PARTS' : undefined, note: note || 'Thiếu linh kiện bắt buộc, đã gửi đề nghị mua.' }
  })
}

export function issueParts(db: Db, user: User, woId: string) {
  need(user, ['KHO'])
  return onWo(db, user, woId, 'Cấp phát linh kiện cho kỹ thuật viên', (w, _c, db) => {
    if (!w.technicianId) throw new ApiError(422, 'Lệnh sửa chữa chưa có kỹ thuật viên nhận linh kiện.')
    const notes: string[] = []
    for (const line of w.parts) {
      if (line.reserved <= 0) continue
      const part = db.parts.find((x) => x.id === line.partId)!
      part.reserved -= line.reserved
      part.onHand -= line.reserved
      db.stockMoves.unshift({
        id: uid('s'),
        at: now(),
        by: user.id,
        type: 'XUAT',
        partId: line.partId,
        qty: line.reserved,
        woCode: w.code,
        note: w.technicianId ? `Giao ${nameOf(db, w.technicianId)}` : undefined,
      })
      notes.push(`${part.name} × ${line.reserved}`)
      line.issued += line.reserved
      line.reserved = 0
    }
    if (!notes.length) throw new ApiError(422, 'Chưa có linh kiện đã giữ để cấp phát.')
    return { note: `Đã cấp phát (BR-15): ${notes.join(', ')}` }
  })
}

export function confirmPartReturn(db: Db, user: User, woId: string, partId: string) {
  need(user, ['KHO'])
  return onWo(db, user, woId, 'Nhận lại linh kiện chưa dùng', (w, _c, db) => {
    const line = w.parts.find((p) => p.partId === partId)
    if (!line || line.returnPending <= 0) throw new ApiError(422, 'Không có linh kiện chờ trả.')
    const part = db.parts.find((x) => x.id === partId)!
    part.onHand += line.returnPending
    db.stockMoves.unshift({ id: uid('s'), at: now(), by: user.id, type: 'TRA', partId, qty: line.returnPending, woCode: w.code })
    const note = `${part.name} × ${line.returnPending} (BR-16)`
    line.returned += line.returnPending
    line.returnPending = 0
    return { note }
  })
}

export function stockIn(db: Db, user: User, partId: string, qty: number, note: string, forPurchase = true) {
  need(user, ['KHO'])
  if (!Number.isSafeInteger(qty) || qty < 1) throw new ApiError(422, 'Số lượng nhập phải là số nguyên lớn hơn 0.')
  const part = db.parts.find((x) => x.id === partId)
  if (!part) throw new ApiError(404, 'Không tìm thấy linh kiện.')
  part.onHand += qty
  // Hàng về theo đề nghị mua đã duyệt: ghi nhận cho đề nghị cũ trước (BR-17), để biết lệnh nào còn chờ hàng.
  // Kho bỏ chọn khi hàng nhập không phải từ đề nghị mua (ví dụ nhà cung cấp đổi bảo hành).
  const credited: string[] = []
  if (forPurchase) {
    let left = qty
    const open = db.approvals
      .filter((a) => a.type === 'MUA_LINH_KIEN' && a.partId === partId && a.status === 'DA_DUYET' && purchaseOpenQty(a) > 0)
      .sort((a, b) => a.requestedAt.localeCompare(b.requestedAt))
    for (const a of open) {
      if (left <= 0) break
      const take = Math.min(left, purchaseOpenQty(a))
      a.received = (a.received ?? 0) + take
      left -= take
      credited.push(`${a.title} × ${take}`)
    }
  }
  db.stockMoves.unshift({ id: uid('s'), at: now(), by: user.id, type: 'NHAP', partId, qty, note })
  audit(
    db,
    user.id,
    'KHO',
    part.sku,
    `Nhập kho ${qty} ${part.unit}`,
    [note, credited.length ? `Theo đề nghị: ${credited.join('; ')}` : ''].filter(Boolean).join(' · ')
  )
}

export function requestPurchase(db: Db, user: User, partId: string, qty: number, reason: string) {
  need(user, ['KHO'])
  const part = db.parts.find((x) => x.id === partId)
  if (!part) throw new ApiError(404, 'Không tìm thấy linh kiện.')
  if (!Number.isSafeInteger(qty) || qty < 1) throw new ApiError(422, 'Số lượng đề nghị mua phải là số nguyên từ 1 trở lên.')
  if (!clean(reason ?? '')) throw new ApiError(422, 'Ghi lý do đề nghị mua.')
  newApproval(db, user, 'MUA_LINH_KIEN', { partId, qty, title: `Đề nghị mua ${qty} ${part.unit} ${part.name}`, detail: reason })
  audit(db, user.id, 'KHO', part.sku, 'Gửi đề nghị mua linh kiện', reason)
}

export function requestAdjust(db: Db, user: User, partId: string, counted: number, reason: string) {
  need(user, ['KHO'])
  if (!reason.trim()) throw new ApiError(422, 'Ghi nguyên nhân chênh lệch (BR-18).')
  const part = db.parts.find((x) => x.id === partId)
  if (!part) throw new ApiError(404, 'Không tìm thấy linh kiện.')
  if (!Number.isSafeInteger(counted) || counted < 0) throw new ApiError(422, 'Số đếm thực tế phải là số nguyên không âm.')
  newApproval(db, user, 'DIEU_CHINH_KHO', { partId, qty: counted, title: `Điều chỉnh tồn ${part.name}: ${part.onHand} → ${counted}`, detail: reason })
  audit(db, user.id, 'KHO', part.sku, 'Gửi đề nghị điều chỉnh tồn kho', reason)
}

// ---------- Sửa chữa (KTV) ----------

export function startRepair(db: Db, user: User, id: string, v: number) {
  need(user, ['KTV'])
  return onCase(db, user, id, v, 'Bắt đầu sửa chữa', (c, db) => {
    expectStatus(c, 'ASSIGNED', 'REWORK')
    const w = findWo(db, c.workOrderId)
    if (w.technicianId !== user.id) throw new ApiError(403, 'Lệnh sửa chữa được giao cho kỹ thuật viên khác.')
    const missing = w.parts.filter((p) => p.issued < p.qty)
    if (missing.length) throw new ApiError(422, 'Chưa nhận đủ linh kiện từ kho (BR-13).')
    if (c.status === 'REWORK') {
      const last = c.qc.at(-1)
      w.tasks.push({ id: `${w.id}-rw${c.reworkCount}`, title: `Xử lý lại: ${last?.defect ?? 'theo kết quả QC'}`, minutes: 30, done: false })
    }
    w.startedAt ??= now()
    return { to: 'IN_REPAIR' }
  })
}

export function toggleTask(db: Db, user: User, woId: string, taskId: string) {
  need(user, ['KTV'])
  const w = findWo(db, woId)
  if (w.technicianId !== user.id) throw new ApiError(403, 'Lệnh sửa chữa được giao cho kỹ thuật viên khác.')
  const c = findCase(db, w.caseId)
  if (c.status !== 'IN_REPAIR') throw new ApiError(422, 'Chỉ cập nhật công việc khi đang sửa.')
  if (openChange(c)) throw new ApiError(422, 'Đang chờ xác nhận đổi phương án. Tạm ngừng công việc cho tới khi có kết quả (BR-12).')
  const t = w.tasks.find((x) => x.id === taskId)
  if (!t) throw new ApiError(404, 'Không tìm thấy công việc.')
  t.done = !t.done
  t.doneAt = t.done ? now() : undefined
  audit(db, user.id, 'WO', w.code, t.done ? `Hoàn thành: ${t.title}` : `Mở lại: ${t.title}`)
}

export function addWoLog(db: Db, user: User, woId: string, text: string) {
  need(user, ['KTV'])
  const w = findWo(db, woId)
  if (w.technicianId !== user.id) throw new ApiError(403, 'Lệnh sửa chữa được giao cho kỹ thuật viên khác.')
  text = clean(text ?? '')
  if (!text) throw new ApiError(422, 'Nhập nội dung nhật ký.')
  w.logs.push({ at: now(), by: user.id, text })
  audit(db, user.id, 'WO', w.code, 'Ghi nhật ký sửa chữa', text)
}

export function finishRepair(db: Db, user: User, id: string, v: number, used: Record<string, number>, note: string) {
  need(user, ['KTV'])
  return onCase(db, user, id, v, 'Hoàn tất sửa chữa, chuyển kiểm tra chất lượng', (c, db) => {
    expectStatus(c, 'IN_REPAIR')
    const w = findWo(db, c.workOrderId)
    if (w.technicianId !== user.id) throw new ApiError(403, 'Lệnh sửa chữa được giao cho kỹ thuật viên khác.')
    if (openChange(c)) throw new ApiError(422, 'Đang chờ xác nhận đổi phương án (BR-12).')
    if (w.tasks.some((t) => !t.done)) throw new ApiError(422, 'Còn công việc chưa hoàn thành (BR-19).')
    if (w.parts.some((p) => p.issued < p.qty)) throw new ApiError(422, 'Chưa nhận đủ linh kiện của phương án hiện hành từ kho.')
    // DEF-PRE-01: chỉ tính phần đã nhận mà chưa dùng, chưa trả và chưa chờ trả (đúng cả ở vòng sửa lại).
    for (const p of w.parts) {
      const remaining = p.issued - p.used - p.returned - p.returnPending
      const u = used[p.partId] ?? remaining
      if (!Number.isInteger(u) || u < 0 || u > remaining) throw new ApiError(422, 'Số linh kiện đã dùng không hợp lệ.')
      p.used += u
      p.returnPending += remaining - u
    }
    w.finishedAt = now()
    if (note.trim()) w.logs.push({ at: now(), by: user.id, text: note })
    return { to: 'TESTING', note }
  })
}

// ---------- Đổi phương án khi đang sửa (BR-12) ----------
// Bảng 6.2 không có bước chuyển riêng cho việc này. Theo RACI: KTV đề xuất, CSKH xét lại điều kiện bảo hành
// và báo giá, quản lý duyệt nếu báo giá bổ sung vượt ngưỡng, khách xác nhận lại (tạm dừng hạn tối đa 5 ngày, PARAM-16).

function needOpenChange(c: WarrantyCase, ...s: PlanChange['status'][]) {
  const ch = openChange(c)
  if (!ch || !s.includes(ch.status)) throw new ApiError(422, 'Không có đề xuất đổi phương án ở bước này. Tải lại để xem trạng thái mới nhất.')
  return ch
}

function applyChange(db: Db, user: User, c: WarrantyCase, ch: PlanChange) {
  const w = findWo(db, c.workOrderId)
  ch.addTasks.forEach((t, i) => w.tasks.push({ id: `${w.id}-pc${ch.no}-${i}`, title: t.title, minutes: t.minutes, done: false }))
  for (const p of ch.addParts) {
    const line = w.parts.find((x) => x.partId === p.partId)
    if (line) line.qty += p.qty
    else w.parts.push({ partId: p.partId, qty: p.qty, reserved: 0, issued: 0, used: 0, returnPending: 0, returned: 0 })
  }
  ch.status = 'DA_AP_DUNG'
  ch.closedAt = now()
  audit(db, user.id, 'WO', w.code, `Áp dụng phương án mới (đề xuất #${ch.no})`, ch.newPlan)
}

// Dừng sửa giữa chừng: bỏ giữ linh kiện chưa cấp; linh kiện đã cấp mà chưa dùng chờ kho nhận lại (BR-16).
function releaseWoParts(db: Db, user: User, w: WorkOrder) {
  for (const line of w.parts) {
    if (line.reserved > 0) {
      const part = db.parts.find((x) => x.id === line.partId)!
      part.reserved -= line.reserved
      db.stockMoves.unshift({ id: uid('s'), at: now(), by: user.id, type: 'BO_GIU', partId: line.partId, qty: line.reserved, woCode: w.code, note: 'Dừng sửa' })
      line.reserved = 0
    }
    line.returnPending = line.issued - line.used - line.returned
    line.qty = line.issued // phần chưa cấp không còn cần nữa
  }
  w.parts = w.parts.filter((l) => l.qty > 0)
  // Đề nghị mua do báo thiếu cho lệnh này mà quản lý chưa duyệt thì không còn cần: hệ thống tự hủy.
  // Không ghi người dừng sửa là người hủy (họ không có quyền phê duyệt); nhật ký ghi vào lệnh sửa chữa.
  for (const ap of db.approvals) {
    if (ap.type !== 'MUA_LINH_KIEN' || ap.woId !== w.id || ap.status !== 'CHO_DUYET') continue
    ap.status = 'DA_HUY'
    ap.decidedAt = now()
    ap.decisionNote = `${w.code} dừng sửa (${nameOf(db, user.id)} ghi nhận), không còn cần mua.`
    audit(db, user.id, 'WO', w.code, 'Tự hủy đề nghị mua chưa duyệt vì dừng sửa', ap.title)
  }
}

export type PlanChangeInput = Pick<PlanChange, 'finding' | 'newPlan' | 'addTasks' | 'addParts' | 'extraLabor'>

export function proposePlanChange(db: Db, user: User, id: string, v: number, d: PlanChangeInput) {
  need(user, ['KTV'])
  return onCase(db, user, id, v, 'Đề xuất đổi phương án sửa chữa', (c, db) => {
    expectStatus(c, 'IN_REPAIR')
    const w = findWo(db, c.workOrderId)
    if (w.technicianId !== user.id) throw new ApiError(403, 'Lệnh sửa chữa được giao cho kỹ thuật viên khác.')
    if (openChange(c)) throw new ApiError(422, 'Đã có đề xuất đổi phương án đang chờ xử lý.')
    if (!d.finding.trim() || !d.newPlan.trim()) throw new ApiError(422, 'Ghi lỗi mới phát hiện và phương án đề xuất.')
    const addTasks = validatePlan(db, { tasks: d.addTasks, parts: d.addParts, labor: d.extraLabor })
    c.planChanges ??= []
    const ch: PlanChange = {
      id: uid('pc'),
      no: c.planChanges.length + 1,
      status: 'CHO_CSKH',
      ...d,
      addTasks,
      oldPlan: currentPlan(c),
      proposedBy: user.id,
      proposedAt: now(),
    }
    c.planChanges.push(ch)
    return { note: `#${ch.no}: ${d.finding}` }
  })
}

export function reviewPlanChange(
  db: Db,
  user: User,
  id: string,
  v: number,
  d: { result: 'MIEN_PHI' | 'CO_PHI' | 'KHONG_DONG_Y'; note: string; quote?: QuoteInput }
) {
  need(user, ['CSKH'])
  if (!['MIEN_PHI', 'CO_PHI', 'KHONG_DONG_Y'].includes(d.result)) throw new ApiError(422, 'Kết quả xét đổi phương án không hợp lệ.')
  const action = {
    MIEN_PHI: 'Chấp nhận đổi phương án, không phát sinh phí',
    CO_PHI: 'Lập báo giá bổ sung cho phương án mới',
    KHONG_DONG_Y: 'Không chấp nhận đổi phương án',
  }[d.result]
  return onCase(db, user, id, v, action, (c, db) => {
    expectStatus(c, 'IN_REPAIR')
    const ch = needOpenChange(c, 'CHO_CSKH')
    if (!d.note.trim()) throw new ApiError(422, 'Ghi căn cứ kết luận (BR-05).')
    Object.assign(ch, { reviewNote: d.note, reviewedBy: user.id, reviewedAt: now() })
    if (d.result === 'KHONG_DONG_Y') {
      Object.assign(ch, { status: 'TU_CHOI', outcome: 'CSKH không chấp nhận, tiếp tục phương án cũ', closedAt: now() })
      return { note: `#${ch.no}: ${d.note}` }
    }
    if (d.result === 'MIEN_PHI') {
      ch.charge = 'MIEN_PHI'
      applyChange(db, user, c, ch)
      ch.outcome = 'Áp dụng, trong phạm vi bảo hành'
      return { note: `#${ch.no}: ${d.note}` }
    }
    const { items, labor, total } = validateQuote(d.quote, 'Báo giá bổ sung')
    const over = total > PARAMS.quoteApprovalThreshold
    const q: Quote = {
      version: c.quotes.length + 1,
      planChangeNo: ch.no,
      items,
      labor,
      total,
      status: over ? 'CHO_DUYET' : 'DA_GUI',
      createdBy: user.id,
      createdAt: now(),
      sentAt: over ? undefined : now(),
    }
    c.quotes.push(q)
    Object.assign(ch, { charge: 'CO_PHI', quoteVersion: q.version })
    if (over) {
      const ap = newApproval(db, user, 'BAO_GIA', {
        caseId: c.id,
        planChangeId: ch.id,
        title: `Báo giá bổ sung ${total.toLocaleString('vi-VN')} đ vượt ngưỡng ${PARAMS.quoteApprovalThreshold.toLocaleString('vi-VN')} đ`,
        detail: `${c.code}, đổi phương án #${ch.no}. ${d.note}`,
      })
      c.pendingApprovalId = ap.id
      ch.status = 'CHO_DUYET'
      return { note: `Báo giá bổ sung v${q.version} chờ quản lý duyệt (BR-07).` }
    }
    ch.status = 'CHO_KHACH'
    c.sla.pauses.push({ reason: 'CHO_XAC_NHAN_GIA', start: now() })
    return { note: `Đã gửi báo giá bổ sung v${q.version} cho khách. Tạm dừng tính hạn tối đa ${PARAMS.pauseQuoteMaxDays} ngày làm việc (PARAM-16).` }
  })
}

export function sendPlanChangeQuote(db: Db, user: User, id: string, v: number) {
  need(user, ['CSKH'])
  return onCase(db, user, id, v, 'Gửi báo giá bổ sung đã duyệt cho khách', (c) => {
    const ch = needOpenChange(c, 'CHO_GUI')
    const q = c.quotes.find((x) => x.version === ch.quoteVersion)
    if (q?.status !== 'DA_DUYET') throw new ApiError(422, 'Báo giá bổ sung chưa được quản lý duyệt.')
    q.status = 'DA_GUI'
    q.sentAt = now()
    ch.status = 'CHO_KHACH'
    c.sla.pauses.push({ reason: 'CHO_XAC_NHAN_GIA', start: now() })
    return { note: `Báo giá v${q.version}. Tạm dừng tính hạn (PARAM-16).` }
  })
}

export function respondPlanChange(
  db: Db,
  user: User,
  id: string,
  v: number,
  d: { accepted: boolean; method: string; note: string; next?: 'TIEP_TUC' | 'TRA_MAY' }
) {
  need(user, ['CSKH'])
  return onCase(db, user, id, v, d.accepted ? 'Khách đồng ý báo giá bổ sung' : 'Khách từ chối báo giá bổ sung', (c, db) => {
    expectStatus(c, 'IN_REPAIR')
    const ch = needOpenChange(c, 'CHO_KHACH')
    if (!d.method) throw new ApiError(422, 'Chọn phương thức khách xác nhận (C08).')
    const q = c.quotes.find((x) => x.version === ch.quoteVersion)!
    Object.assign(q, { status: d.accepted ? 'KHACH_DONG_Y' : 'KHACH_TU_CHOI', confirmMethod: d.method, confirmNote: d.note, respondedAt: now() })
    endPause(c, 'CHO_XAC_NHAN_GIA')
    if (d.accepted) {
      applyChange(db, user, c, ch)
      ch.outcome = `Khách đồng ý báo giá v${q.version}`
      return { note: `${d.method}${d.note ? `. ${d.note}` : ''}` }
    }
    Object.assign(ch, { status: 'TU_CHOI', closedAt: now() })
    if (d.next === 'TRA_MAY') {
      ch.outcome = 'Khách từ chối, dừng sửa và trả thiết bị'
      releaseWoParts(db, user, findWo(db, c.workOrderId))
      endPause(c, 'CHO_LINH_KIEN')
      return { to: 'RETURN_PENDING', note: `${d.method}. Khách không đồng ý chi phí phát sinh, dừng sửa.` }
    }
    ch.outcome = 'Khách từ chối, tiếp tục phương án cũ'
    return { note: `${d.method}. Tiếp tục theo phương án cũ.` }
  })
}

// ---------- Kiểm tra chất lượng (QC) ----------

export function submitQc(db: Db, user: User, id: string, v: number, items: QcItem[], defect: string, photos: Photo[] = []) {
  need(user, ['QC'])
  return onCase(db, user, id, v, 'Ghi kết quả kiểm tra chất lượng', (c, db) => {
    expectStatus(c, 'TESTING')
    const w = findWo(db, c.workOrderId)
    if (w.technicianId === user.id) throw new ApiError(403, 'Người kiểm tra phải khác người sửa.')
    // QA-DEF-004 (BR-20): phải kiểm đủ các mục bắt buộc theo loại thiết bị; "bắt buộc" lấy từ danh mục, không tin dữ liệu gửi lên.
    const kind = db.devices.find((x) => x.id === c.deviceId)?.kind
    const required = kind ? QC_CHECKLIST[kind].filter((i) => i.mandatory) : []
    if (!items.length || !required.length) throw new ApiError(422, 'Chưa có kết quả kiểm tra. Kiểm theo danh mục của loại thiết bị.')
    if (new Set(items.map((i) => i.label)).size !== items.length) throw new ApiError(422, 'Danh sách kiểm tra có mục bị trùng. Tải lại và kiểm lại.')
    const missing = required.filter((r) => !items.some((i) => i.label === r.label))
    if (missing.length) throw new ApiError(422, `Chưa kiểm mục bắt buộc: ${missing.map((r) => r.label).join(', ')}.`)
    const pass = required.every((r) => items.some((i) => i.label === r.label && i.pass))
    if (!pass && !defect.trim()) throw new ApiError(422, 'Kết quả không đạt phải mô tả lỗi còn tồn tại.')
    // Lưu cờ "bắt buộc" theo danh mục, không theo dữ liệu gửi lên.
    const saved = items.map((i) => ({ ...i, mandatory: required.some((r) => r.label === i.label) }))
    c.qc.push({
      round: c.qc.length + 1,
      items: saved,
      pass,
      defect: pass ? undefined : defect,
      photos: photos.length ? photos : undefined,
      by: user.id,
      at: now(),
    })
    if (pass) {
      c.readyAt = now()
      return { to: 'READY_FOR_DELIVERY', note: `Đạt lần ${c.qc.length}` }
    }
    if (c.reworkCount >= PARAMS.maxRework) {
      const ap = newApproval(db, user, 'XEM_XET_QC', { caseId: c.id, title: `${c.code} không đạt QC sau ${c.reworkCount} lần sửa lại`, detail: defect })
      c.pendingApprovalId = ap.id
      return { to: 'MANAGER_REVIEW', note: defect }
    }
    c.reworkCount += 1
    return { to: 'REWORK', note: `Sửa lại lần ${c.reworkCount}: ${defect}` }
  })
}

// ---------- Bàn giao (TN) ----------

export function handover(db: Db, user: User, id: string, v: number, d: Omit<Handover, 'by' | 'at' | 'withoutRepair'>) {
  need(user, ['TN'])
  return onCase(db, user, id, v, 'Bàn giao thiết bị', (c) => {
    expectStatus(c, 'READY_FOR_DELIVERY')
    const withoutRepair = !!c.returnConclusion && !c.qc.some((q) => q.pass)
    if (!withoutRepair && !c.qc.at(-1)?.pass) throw new ApiError(422, 'Kết quả kiểm tra chất lượng mới nhất chưa đạt (BR-23).')
    if (!d.accessoriesOk || !d.conditionOk || !d.signed) throw new ApiError(422, 'Cần đối chiếu phụ kiện, tình trạng và có xác nhận của người nhận (BR-24).')
    // DEF-PRE-05: kiểm đúng các mục bắt buộc của form bàn giao (SĐT người nhận không bắt buộc).
    const recipientName = clean(d.recipientName ?? '')
    if (!recipientName) throw new ApiError(422, 'Nhập tên người nhận.')
    const idNote = clean(d.idNote ?? '')
    if (!idNote) throw new ApiError(422, 'Ghi cách xác thực người nhận.')
    if (d.relation !== 'CHINH_CHU' && d.relation !== 'NHAN_HO') throw new ApiError(422, 'Chọn người nhận là chính chủ hay nhận hộ.')
    if (!Number.isFinite(d.inspectionFee) || d.inspectionFee < 0) throw new ApiError(422, 'Phí kiểm tra không hợp lệ.')
    c.handover = { ...d, recipientName, idNote, recipientPhone: clean(d.recipientPhone ?? ''), withoutRepair, by: user.id, at: now() }
    return { to: 'COMPLETED', note: `Người nhận: ${recipientName} (${d.relation === 'CHINH_CHU' ? 'chính chủ' : 'nhận hộ'})` }
  })
}

// ---------- Phê duyệt (QL) ----------

export function decideApproval(db: Db, user: User, approvalId: string, d: { approve: boolean; note: string; option?: 'SUA_TIEP' | 'TRA_MAY' }) {
  need(user, ['QL'])
  const ap = db.approvals.find((a) => a.id === approvalId)
  if (!ap) throw new ApiError(404, 'Không tìm thấy đề nghị.')
  if (ap.status !== 'CHO_DUYET') throw new ApiError(409, 'Đề nghị này đã được xử lý.')
  if (!d.approve && !d.note.trim()) throw new ApiError(422, 'Ghi lý do khi từ chối.')
  if (ap.type === 'XEM_XET_QC' && !d.option) throw new ApiError(422, 'Chọn phương án tiếp theo.')
  if (ap.type === 'DIEU_CHINH_KHO' && d.approve) {
    const p = db.parts.find((x) => x.id === ap.partId)
    if (p && (ap.qty ?? p.onHand) < p.reserved)
      throw new ApiError(422, `Không điều chỉnh được: ${p.name} đang giữ ${p.reserved} cho lệnh sửa chữa, nhiều hơn số đếm thực tế.`)
  }
  ap.status = d.approve ? 'DA_DUYET' : 'TU_CHOI'
  ap.decidedBy = user.id
  ap.decidedAt = now()
  ap.decisionNote = d.note
  ap.decisionOption = d.option

  const c = ap.caseId ? findCase(db, ap.caseId) : undefined
  const move = (to: CaseStatus | undefined, action: string) => {
    if (!c) return
    const from = c.status
    if (to) setStatus(c, to)
    c.version += 1
    c.pendingApprovalId = undefined
    c.events.push({ at: now(), by: user.id, action, from: to ? from : undefined, to, note: d.note })
  }

  switch (ap.type) {
    case 'BAO_GIA': {
      const q = c!.quotes.at(-1)!
      q.status = d.approve ? 'DA_DUYET' : 'TU_CHOI_DUYET'
      const ch = ap.planChangeId ? c!.planChanges?.find((x) => x.id === ap.planChangeId) : undefined
      if (ch) {
        // Báo giá bổ sung khi đổi phương án: phiếu vẫn đang sửa, chỉ đề xuất chuyển bước.
        ch.status = d.approve ? 'CHO_GUI' : 'CHO_CSKH'
        move(undefined, d.approve ? `Quản lý duyệt báo giá bổ sung v${q.version}` : `Quản lý từ chối báo giá bổ sung v${q.version}`)
      } else move('ELIGIBILITY_REVIEW', d.approve ? 'Quản lý duyệt báo giá' : 'Quản lý từ chối báo giá')
      break
    }
    case 'NGOAI_LE_BH':
      c!.eligibility = c!.eligibility && { ...c!.eligibility, exceptionApproved: d.approve }
      move('ELIGIBILITY_REVIEW', d.approve ? 'Quản lý duyệt ngoại lệ bảo hành' : 'Quản lý từ chối ngoại lệ')
      break
    case 'HUY_HO_SO':
      move(d.approve ? 'CANCELLED' : undefined, d.approve ? 'Quản lý duyệt hủy phiếu' : 'Quản lý từ chối hủy phiếu')
      if (d.approve) c!.cancelReason = ap.detail
      break
    case 'XEM_XET_QC':
      move(
        d.option === 'SUA_TIEP' ? 'IN_REPAIR' : 'RETURN_PENDING',
        d.option === 'SUA_TIEP' ? 'Quản lý duyệt sửa tiếp' : 'Quản lý duyệt dừng sửa, trả thiết bị'
      )
      if (d.option === 'TRA_MAY') releaseWoParts(db, user, findWo(db, c!.workOrderId))
      if (d.option === 'SUA_TIEP') {
        const w = findWo(db, c!.workOrderId)
        w.tasks.push({ id: `${w.id}-mr${Date.now()}`, title: `Xử lý theo chỉ đạo quản lý: ${d.note || 'xem lịch sử phiếu'}`, minutes: 60, done: false })
      }
      break
    case 'DIEU_CHINH_KHO':
      if (d.approve) {
        const p = db.parts.find((x) => x.id === ap.partId)!
        db.stockMoves.unshift({ id: uid('s'), at: now(), by: user.id, type: 'DIEU_CHINH', partId: p.id, qty: (ap.qty ?? p.onHand) - p.onHand, note: ap.detail })
        p.onHand = ap.qty ?? p.onHand
      }
      break
    case 'MUA_LINH_KIEN':
      // Không cần sửa lệnh: số đang chờ mua tính từ chính các đề nghị (domain/parts.ts). Bị từ chối thì phần đó
      // thành "chưa đề nghị" và kho báo thiếu lại được.
      break
  }
  audit(db, user.id, 'PHE_DUYET', ap.title, d.approve ? 'Duyệt' : 'Từ chối', d.note)
}

// ---------- Khiếu nại ----------

export function createComplaint(db: Db, user: User, caseId: string, content: string) {
  need(user, ['CSKH'])
  if (!content.trim()) throw new ApiError(422, 'Nhập nội dung khiếu nại.')
  findCase(db, caseId)
  db.counters.complaint += 1
  const code = `KN-${String(db.counters.complaint).padStart(4, '0')}`
  db.complaints.unshift({ id: uid('q'), code, caseId, content, status: 'MOI', createdBy: user.id, createdAt: now(), updatedAt: now() })
  audit(db, user.id, 'KHIEU_NAI', code, 'Tiếp nhận khiếu nại', content)
}

export function updateComplaint(db: Db, user: User, id: string, status: 'DANG_XU_LY' | 'CHUYEN_QUAN_LY' | 'DA_GIAI_QUYET', resolution: string) {
  need(user, ['CSKH', 'QL'])
  const q = db.complaints.find((x) => x.id === id)
  if (!q) throw new ApiError(404, 'Không tìm thấy khiếu nại.')
  if (status === 'DA_GIAI_QUYET' && !resolution.trim()) throw new ApiError(422, 'Ghi kết quả giải quyết.')
  if (status === 'CHUYEN_QUAN_LY' && user.role !== 'CSKH') throw new ApiError(403, 'Chỉ CSKH chuyển khiếu nại lên quản lý.')
  q.status = status
  if (status === 'DA_GIAI_QUYET') q.resolution = resolution.trim()
  q.log = [...(q.log ?? []), { at: now(), by: user.id, status, text: resolution.trim() }]
  q.updatedAt = now()
  audit(db, user.id, 'KHIEU_NAI', q.code, `Cập nhật: ${status}`, resolution)
}

// ---------- Tài khoản (QL) ----------

const ROLES: User['role'][] = ['TN', 'CSKH', 'DP', 'KTV', 'KHO', 'QC', 'QL']

// Trả về tài khoản vừa tạo/cập nhật. Tài khoản mới chưa có mật khẩu: lớp gọi đặt mật khẩu ban đầu.
export function saveUser(db: Db, user: User, u: Pick<User, 'name' | 'username' | 'role' | 'phone' | 'active'> & { id?: string }) {
  need(user, ['QL'])
  const username = clean(String(u.username ?? '')).toLowerCase()
  if (!/^[a-z0-9._-]{3,32}$/.test(username)) throw new ApiError(422, 'Tên đăng nhập 3–32 ký tự, chỉ gồm chữ thường, số và . _ -')
  const name = clean(String(u.name ?? ''))
  if (!name) throw new ApiError(422, 'Nhập họ tên.')
  if (!ROLES.includes(u.role)) throw new ApiError(422, 'Vai trò không hợp lệ.')
  if (db.users.some((x) => x.username.toLowerCase() === username && x.id !== u.id)) throw new ApiError(422, 'Tên đăng nhập đã tồn tại.')
  if (u.id === user.id && !u.active) throw new ApiError(422, 'Không thể tự khóa tài khoản đang đăng nhập.')
  const data = { name, username, role: u.role, phone: clean(String(u.phone ?? '')), active: !!u.active }
  if (u.id) {
    const target = db.users.find((x) => x.id === u.id)
    if (!target) throw new ApiError(404, 'Không tìm thấy tài khoản.')
    Object.assign(target, data)
    audit(db, user.id, 'TAI_KHOAN', username, 'Cập nhật tài khoản', `${u.role}${data.active ? '' : ', đã khóa'}`)
    return target
  }
  const created: User = { ...data, id: uid('u'), password: '' }
  db.users.push(created)
  audit(db, user.id, 'TAI_KHOAN', username, 'Tạo tài khoản', u.role)
  return created
}

// Lớp gọi đặt lại mật khẩu mặc định sau khi hàm này ghi nhật ký.
export function resetPassword(db: Db, user: User, userId: string) {
  need(user, ['QL'])
  const u = db.users.find((x) => x.id === userId)
  if (!u) throw new ApiError(404, 'Không tìm thấy tài khoản.')
  audit(db, user.id, 'TAI_KHOAN', u.username, 'Đặt lại mật khẩu')
  return u
}

// ---------- Lịch làm việc (QL) ----------

export function addHoliday(db: Db, user: User, date: string, name: string) {
  need(user, ['QL'])
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new ApiError(422, 'Chọn ngày nghỉ.')
  if (!name.trim()) throw new ApiError(422, 'Ghi tên ngày nghỉ.')
  if (db.holidays.some((h) => h.date === date)) throw new ApiError(422, 'Ngày này đã có trong lịch nghỉ.')
  db.holidays.push({ date, name: name.trim() })
  db.holidays.sort((a, b) => a.date.localeCompare(b.date))
  audit(db, user.id, 'CAU_HINH', date, 'Thêm ngày nghỉ', name.trim())
}

export function removeHoliday(db: Db, user: User, date: string) {
  need(user, ['QL'])
  const h = db.holidays.find((x) => x.date === date)
  if (!h) throw new ApiError(404, 'Ngày nghỉ không còn trong lịch.')
  db.holidays = db.holidays.filter((x) => x.date !== date)
  audit(db, user.id, 'CAU_HINH', date, 'Xóa ngày nghỉ', h.name)
}

// ---------- Khách phản hồi báo giá trên Customer Portal (TV7-06) ----------
// Khách đã xác thực bằng mã phiếu + số điện thoại + mã OTP (lớp gọi kiểm OTP). Ghi nhận như CSKH ghi phản hồi,
// phương thức "Cổng khách hàng (OTP)" (C08). Người thao tác ghi là 'khach'.
export function customerRespondQuote(db: Db, caseId: string, accepted: boolean) {
  const c = findCase(db, caseId)
  const actor: User = { id: 'khach', username: 'khach', password: '', name: 'Khách hàng', role: 'CSKH', phone: '', active: true }
  const q = c.quotes.at(-1)
  if (c.status !== 'QUOTED' || q?.status !== 'DA_GUI') throw new ApiError(422, 'Phiếu không có báo giá đang chờ bạn xác nhận.')
  return recordQuoteResponse(db, actor, c.id, c.version, {
    accepted,
    method: 'Cổng khách hàng (OTP)',
    note: accepted ? 'Khách đồng ý trên cổng khách hàng' : 'Khách từ chối trên cổng khách hàng',
  })
}
