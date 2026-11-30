import { PARAMS } from './params'
import type { CauseType, DeviceKind, EligibilityDecision, WarrantyCase, WarrantyCheck } from './types'

export const DEVICE_KIND_LABEL: Record<DeviceKind, string> = {
  laptop: 'Laptop',
  pc: 'Máy tính để bàn',
  printer: 'Máy in',
}

export const ACCESSORIES = ['Sạc / adapter', 'Cáp nguồn', 'Túi chống sốc', 'Chuột', 'Hộp máy', 'Hộp mực']

export const WARRANTY_CHECK_LABEL: Record<WarrantyCheck, string> = {
  CON_HAN: 'Còn hạn bảo hành',
  HET_HAN: 'Hết hạn bảo hành',
  CHUA_DU_THONG_TIN: 'Chưa đủ thông tin',
}

export const CAUSE_LABEL: Record<CauseType, string> = {
  PHAN_CUNG: 'Lỗi phần cứng',
  PHAN_MEM: 'Lỗi phần mềm',
  NUOC_ROI_VO: 'Rơi vỡ / vào nước',
  TU_THAO_LAP: 'Tự ý tháo lắp, can thiệp',
  CHUA_XAC_DINH: 'Chưa xác định',
}

export const DECISION_LABEL: Record<EligibilityDecision, string> = {
  MIEN_PHI: 'Bảo hành miễn phí',
  CO_PHI: 'Sửa có phí',
  NGOAI_LE: 'Đề nghị ngoại lệ (quản lý duyệt)',
  KHONG_SUA: 'Không sửa, trả thiết bị',
}

// Bảng quyết định D1–D10 (Phần 5.2). CSKH là người kết luận (C01), nhưng mã quy tắc phải khớp dữ liệu phiếu.
// D6, D7 chưa đủ căn cứ nên không có kết luận: bổ sung thông tin hoặc kiểm tra thêm trước (BR-06).
export const DECISION_RULES: { code: string; when: string; decision?: EligibilityDecision }[] = [
  { code: 'D1', when: 'Còn bảo hành, lỗi thuộc phạm vi bảo hành', decision: 'MIEN_PHI' },
  { code: 'D2', when: 'Còn bảo hành sau sửa chữa, lỗi thuộc lần sửa trước', decision: 'MIEN_PHI' },
  { code: 'D3', when: 'Hết bảo hành, thiết bị sửa được', decision: 'CO_PHI' },
  { code: 'D4', when: 'Còn bảo hành nhưng rơi vỡ / vào nước', decision: 'CO_PHI' },
  { code: 'D5', when: 'Còn bảo hành nhưng tự ý tháo lắp', decision: 'CO_PHI' },
  { code: 'D6', when: 'Chưa đủ thông tin xác minh' },
  { code: 'D7', when: 'Còn bảo hành, chưa xác định nguyên nhân' },
  { code: 'D8', when: 'Hết bảo hành, khách yêu cầu sửa/thay linh kiện', decision: 'CO_PHI' },
  { code: 'D9', when: 'Còn bảo hành, lỗi phần mềm thuộc phạm vi', decision: 'MIEN_PHI' },
  { code: 'D10', when: 'Không thể sửa tại trung tâm', decision: 'KHONG_SUA' },
]

export type RuleFacts = {
  warranty?: WarrantyCheck
  cause?: CauseType
  repairable?: boolean
  afterRepair?: boolean // thiết bị còn bảo hành sau lần sửa trước (D2, PARAM-01)
}

// Các mã quy tắc khớp với dữ liệu của phiếu. Phần tử đầu tiên là gợi ý, các mã sau CSKH chọn khi có căn cứ.
export function applicableRules(f: RuleFacts): string[] {
  if (f.repairable === false) return ['D10']
  if (!f.warranty || f.warranty === 'CHUA_DU_THONG_TIN') return ['D6']
  const excluded = f.cause === 'NUOC_ROI_VO' || f.cause === 'TU_THAO_LAP' || f.cause === 'CHUA_XAC_DINH'
  const d2 = f.afterRepair && !excluded ? ['D2'] : []
  if (f.warranty === 'HET_HAN') return ['D3', 'D8', ...d2]
  switch (f.cause) {
    case 'NUOC_ROI_VO':
      return ['D4']
    case 'TU_THAO_LAP':
      return ['D5']
    case 'PHAN_MEM':
      return ['D9', ...d2]
    case 'CHUA_XAC_DINH':
      return ['D7']
    default:
      return ['D1', ...d2]
  }
}

export const suggestRule = (warranty: WarrantyCheck | undefined, cause: CauseType | undefined, repairable: boolean | undefined) =>
  applicableRules({ warranty, cause, repairable })[0]

// Thiết bị còn bảo hành sau sửa chữa: đã có phiếu sửa xong, bàn giao chưa quá 6 tháng (PARAM-01).
export function hasAfterRepairWarranty(cases: WarrantyCase[], c: Pick<WarrantyCase, 'id' | 'deviceId' | 'createdAt'>) {
  return cases.some((x) => {
    if (x.id === c.id || x.deviceId !== c.deviceId || x.status !== 'COMPLETED' || !x.handover || x.handover.withoutRepair) return false
    const end = new Date(x.handover.at)
    end.setUTCMonth(end.getUTCMonth() + PARAMS.warrantyAfterRepairMonths)
    return end.getTime() > Date.parse(c.createdAt) && Date.parse(x.handover.at) <= Date.parse(c.createdAt)
  })
}

// Dữ liệu của phiếu dùng để đối chiếu bảng quyết định.
export const ruleFacts = (cases: WarrantyCase[], c: WarrantyCase): RuleFacts => ({
  warranty: c.precheck?.warranty,
  cause: c.diagnosis?.causeType,
  repairable: c.diagnosis?.repairable,
  afterRepair: hasAfterRepairWarranty(cases, c),
})

// Kết luận được phép theo mã quy tắc. Muốn làm khác bảng quyết định thì phải qua quản lý (NGOAI_LE).
export function allowedDecisions(repairable: boolean, exceptionApproved: boolean | undefined, ruleCode: string): EligibilityDecision[] {
  if (!repairable) return ['KHONG_SUA']
  if (exceptionApproved === false) return ['CO_PHI', 'KHONG_SUA']
  if (exceptionApproved === true) return ['MIEN_PHI', 'CO_PHI', 'KHONG_SUA']
  const rule = DECISION_RULES.find((r) => r.code === ruleCode)
  switch (rule?.decision) {
    case 'MIEN_PHI':
      return ['MIEN_PHI', 'KHONG_SUA']
    case 'CO_PHI':
      return ['CO_PHI', 'NGOAI_LE', 'KHONG_SUA']
    case 'KHONG_SUA':
      return ['KHONG_SUA']
    default:
      return rule ? ['NGOAI_LE', 'KHONG_SUA'] : []
  }
}

// Checklist QC theo loại thiết bị (BR-20). Nội dung tiêu chí do TV6 đề xuất, chờ TV2 xác nhận.
export const QC_CHECKLIST: Record<DeviceKind, { label: string; mandatory: boolean }[]> = {
  laptop: [
    { label: 'Lên nguồn, khởi động vào hệ điều hành', mandatory: true },
    { label: 'Lỗi khách báo đã được khắc phục', mandatory: true },
    { label: 'Màn hình hiển thị bình thường', mandatory: true },
    { label: 'Bàn phím, touchpad hoạt động', mandatory: true },
    { label: 'Sạc pin, nhận adapter', mandatory: true },
    { label: 'Cổng USB, âm thanh, wifi', mandatory: false },
    { label: 'Vỏ máy không phát sinh trầy xước mới', mandatory: true },
  ],
  pc: [
    { label: 'Lên nguồn, khởi động vào hệ điều hành', mandatory: true },
    { label: 'Lỗi khách báo đã được khắc phục', mandatory: true },
    { label: 'Chạy thử tải nặng 15 phút không treo', mandatory: true },
    { label: 'Cổng kết nối, mạng', mandatory: false },
    { label: 'Vỏ máy không phát sinh trầy xước mới', mandatory: true },
  ],
  printer: [
    { label: 'Lên nguồn, không báo lỗi', mandatory: true },
    { label: 'Lỗi khách báo đã được khắc phục', mandatory: true },
    { label: 'In thử trang mẫu rõ nét, không kẹt giấy', mandatory: true },
    { label: 'Kết nối USB / mạng', mandatory: false },
  ],
}

export const CONFIRM_METHODS = [
  'Ký xác nhận tại quầy',
  'Xác nhận qua Customer Portal',
  'Mã OTP gửi tới số điện thoại khách',
  'Gọi điện có ghi âm, quản lý duyệt',
]

export const INFO_REQUEST_REASONS = [
  'Thiếu hóa đơn / phiếu bảo hành',
  'Không tìm thấy serial trong dữ liệu bảo hành',
  'Serial trên máy không khớp chứng từ',
  'Cần khách xác nhận thông tin liên hệ',
]

// Gợi ý kết quả kiểm tra sơ bộ từ ngày mua (C05: không có chứng từ thì "chưa đủ thông tin").
export function warrantyAuto(purchaseDate: string | undefined, months: number, now = Date.now()): WarrantyCheck {
  if (!purchaseDate) return 'CHUA_DU_THONG_TIN'
  return now - Date.parse(purchaseDate) < months * 30.44 * 86400_000 ? 'CON_HAN' : 'HET_HAN'
}
