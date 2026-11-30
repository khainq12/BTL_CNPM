// Danh mục hiển thị và danh mục cấu hình (loại thiết bị, phụ kiện, checklist QC, lý do).
import type { CauseType, DeviceKind, EligibilityDecision, WarrantyCheck } from './types'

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
