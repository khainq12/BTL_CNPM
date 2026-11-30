// Cảnh báo chậm trễ và nhắc báo giá (BR-25, PARAM-04, 09, 15, 18). Chỉ tính từ dữ liệu phiếu, không đổi dữ liệu.
// Cách tách "điều kiện cảnh báo" và "thao tác xử lý" lấy từ bản của Tường Anh (TV7, reference/tv7-tuong-anh/src/sla).
import { PARAMS, WORK_DAY_MINUTES } from '../model/params'
import type { Alert, AlertKind, Quote, Role, User, WarrantyCase } from '../model/types'
import { addWorkingMinutes, openPause, slaInfo, waitingForParts } from './sla'

export const ALERT_LABEL: Record<AlertKind, string> = {
  SAP_QUA_HAN: 'Sắp quá hạn',
  QUA_HAN: 'Quá hạn',
  CHO_LINH_KIEN: 'Chờ linh kiện quá lâu',
  BAO_GIA_CHUA_TRA_LOI: 'Khách chưa trả lời báo giá',
}

// Người nhận: BR-25 và PARAM-15 gửi điều phối viên, quản lý; PARAM-04 gửi CSKH.
export const ALERT_RECIPIENTS: Record<AlertKind, Role[]> = {
  SAP_QUA_HAN: ['DP', 'QL'],
  QUA_HAN: ['DP', 'QL'],
  CHO_LINH_KIEN: ['DP', 'QL'],
  BAO_GIA_CHUA_TRA_LOI: ['CSKH'],
}

export const canSeeAlert = (me: Pick<User, 'role'>, a: Pick<Alert, 'kind'>) => ALERT_RECIPIENTS[a.kind].includes(me.role)

const workingDaysAfter = (iso: string, days: number) => addWorkingMinutes(Date.parse(iso), days * WORK_DAY_MINUTES)

// Báo giá đang chờ khách: báo giá đầu (QUOTED) hoặc báo giá bổ sung khi đổi phương án (IN_REPAIR, BR-12).
export function waitingQuote(c: WarrantyCase): (Quote & { sentAt: string }) | undefined {
  const q =
    c.status === 'QUOTED'
      ? c.quotes.at(-1)
      : c.status === 'IN_REPAIR'
        ? c.quotes.find((x) => x.version === c.planChanges?.find((p) => p.status === 'CHO_KHACH')?.quoteVersion)
        : undefined
  return q?.status === 'DA_GUI' && q.sentAt ? { ...q, sentAt: q.sentAt } : undefined
}

// Lịch nhắc khách (PARAM-18) và thời điểm báo CSKH gọi lại (PARAM-04), tính theo ngày làm việc từ lúc gửi báo giá.
export function quoteSchedule(sentAt: string) {
  return {
    reminders: PARAMS.quoteReminderDays.map((days, i) => ({ no: i + 1, at: workingDaysAfter(sentAt, days) })),
    callAt: workingDaysAfter(sentAt, PARAMS.quoteWaitDays),
  }
}

// Lần nhắc cần gửi lúc này. Nếu hệ thống ngừng chạy qua nhiều mốc thì chỉ gửi lần gần nhất; đã tới hạn CSKH gọi lại thì thôi nhắc.
export function dueReminder(c: WarrantyCase, now = Date.now()): { key: string; no: number } | undefined {
  const q = waitingQuote(c)
  if (!q) return undefined
  const s = quoteSchedule(q.sentAt)
  if (now >= s.callAt) return undefined
  const r = s.reminders.filter((x) => x.at <= now).at(-1)
  return r && { key: `nhac-bao-gia:${c.id}:v${q.version}:${r.no}`, no: r.no }
}

export type AlertDraft = { key: string; kind: AlertKind; detail: string; dueAt?: string }

// Các cảnh báo đang đúng với phiếu tại thời điểm now. Khóa cố định theo từng lần vi phạm nên quét lại không sinh trùng.
export function currentAlerts(c: WarrantyCase, now = Date.now()): AlertDraft[] {
  const out: AlertDraft[] = []
  const s = slaInfo(c, now)
  if (s.kind === 'soon') out.push({ key: `han:${c.id}:soon:${s.dueAt}`, kind: 'SAP_QUA_HAN', detail: s.detail, dueAt: s.dueAt })
  if (s.kind === 'overdue') out.push({ key: `han:${c.id}:overdue:${s.dueAt}`, kind: 'QUA_HAN', detail: s.detail, dueAt: s.dueAt })
  const p = waitingForParts(c) ? openPause(c, 'CHO_LINH_KIEN') : undefined
  if (p && now >= workingDaysAfter(p.start, PARAMS.partWaitWarnDays))
    out.push({ key: `linh-kien:${c.id}:${p.start}`, kind: 'CHO_LINH_KIEN', detail: `Thiếu linh kiện quá ${PARAMS.partWaitWarnDays} ngày làm việc (PARAM-15).` })
  const q = waitingQuote(c)
  if (q && now >= quoteSchedule(q.sentAt).callAt)
    out.push({
      key: `bao-gia:${c.id}:v${q.version}`,
      kind: 'BAO_GIA_CHUA_TRA_LOI',
      detail: `Báo giá v${q.version} quá ${PARAMS.quoteWaitDays} ngày làm việc khách chưa trả lời. Liên hệ trực tiếp, không tự coi là từ chối (PARAM-04).`,
    })
  return out
}

// Lý do hệ thống tự đóng khi điều kiện cảnh báo không còn.
export function closeReason(c: WarrantyCase | undefined, kind: AlertKind, now = Date.now()) {
  if (!c) return 'Phiếu không còn.'
  if (kind === 'CHO_LINH_KIEN') return 'Không còn chờ linh kiện.'
  if (kind === 'BAO_GIA_CHUA_TRA_LOI') return 'Báo giá không còn chờ khách trả lời.'
  const s = slaInfo(c, now)
  if (kind === 'SAP_QUA_HAN' && s.kind === 'overdue') return 'Đã chuyển sang cảnh báo quá hạn.'
  if (s.kind === 'paused') return 'Thời hạn đang tạm dừng.'
  return 'Đã xong việc hoặc hạn đã được tính lại.'
}

export type AlertAction = 'XU_LY' | 'CHUYEN_QUAN_LY'

// Thao tác được phép. Điều phối viên xử lý hoặc chuyển quản lý; đã chuyển thì chỉ quản lý xử lý; báo giá thì CSKH xử lý.
export function alertActions(me: Pick<User, 'role'>, a: Pick<Alert, 'kind' | 'status'>): AlertAction[] {
  if (a.status === 'DA_XU_LY' || !canSeeAlert(me, a)) return []
  if (me.role === 'DP') return a.status === 'MOI' ? ['XU_LY', 'CHUYEN_QUAN_LY'] : []
  return ['XU_LY']
}
