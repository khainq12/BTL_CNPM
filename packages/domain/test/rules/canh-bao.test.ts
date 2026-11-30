import { beforeEach, describe, expect, it } from 'vitest'
import { afterRepairWarrantyUntil } from '../../src/rules/decision'
import { currentAlerts, dueReminder, quoteSchedule } from '../../src/rules/alerts'
import { setHolidays } from '../../src/rules/sla'
import type { WarrantyCase } from '../../src/model/types'

// Giờ Việt Nam. 30/11/2026 là thứ Hai, 06/12 là Chủ nhật.
const vn = (s: string) => Date.parse(`${s}:00+07:00`)
const iso = (s: string) => new Date(vn(s)).toISOString()
const SENT = '2026-11-30T10:00'

const base = (over: Partial<WarrantyCase>): WarrantyCase =>
  ({ id: 'k', status: 'QUOTED', quotes: [], sla: { pauses: [] }, events: [], qc: [], createdAt: iso(SENT), ...over }) as unknown as WarrantyCase
const quoted = (sentAt = SENT) => base({ quotes: [{ version: 1, status: 'DA_GUI', sentAt: iso(sentAt) }] as never })
const kinds = (c: WarrantyCase, at: string) => currentAlerts(c, vn(at)).map((a) => a.kind)

beforeEach(() => setHolidays([]))

describe('Nhắc báo giá (PARAM-18) và báo CSKH gọi lại (PARAM-04)', () => {
  it.each([
    ['trước mốc 2 ngày 1 phút', '2026-12-02T09:59', undefined],
    ['đúng mốc 2 ngày làm việc', '2026-12-02T10:00', 1],
    ['trước mốc 4 ngày 1 phút', '2026-12-04T09:59', 1],
    ['đúng mốc 4 ngày làm việc', '2026-12-04T10:00', 2],
    ['đã tới hạn CSKH gọi lại thì thôi nhắc', '2026-12-05T10:00', undefined],
  ])('%s', (_n, at, no) => expect(dueReminder(quoted(), vn(at))?.no).toBe(no))

  it('cảnh báo CSKH đúng từ 5 ngày làm việc', () => {
    expect(kinds(quoted(), '2026-12-05T09:59')).toEqual([])
    expect(kinds(quoted(), '2026-12-05T10:00')).toEqual(['BAO_GIA_CHUA_TRA_LOI'])
  })

  it('Chủ nhật và ngày lễ không tính', () => {
    expect(quoteSchedule(iso('2026-12-04T10:00')).reminders[0].at).toBe(vn('2026-12-07T10:00'))
    setHolidays(['2026-12-01'])
    expect(quoteSchedule(iso(SENT)).reminders[0].at).toBe(vn('2026-12-03T10:00'))
  })

  it('khách đã trả lời, hoặc báo giá còn chờ duyệt, thì không nhắc và không cảnh báo', () => {
    for (const status of ['KHACH_DONG_Y', 'KHACH_TU_CHOI', 'CHO_DUYET', 'DA_DUYET']) {
      const c = base({ quotes: [{ version: 1, status, sentAt: iso(SENT) }] as never })
      expect(dueReminder(c, vn('2026-12-03T10:00'))).toBeUndefined()
      expect(kinds(c, '2026-12-20T10:00')).toEqual([])
    }
  })

  it('báo giá bổ sung khi đang sửa (BR-12) cũng được nhắc', () => {
    const c = base({
      status: 'IN_REPAIR',
      quotes: [{ version: 2, status: 'DA_GUI', sentAt: iso(SENT) }] as never,
      planChanges: [{ status: 'CHO_KHACH', quoteVersion: 2 }] as never,
    })
    expect(dueReminder(c, vn('2026-12-02T10:00'))).toMatchObject({ no: 1, key: 'nhac-bao-gia:k:v2:1' })
  })
})

describe('Cảnh báo hạn (PARAM-09) và chờ linh kiện (PARAM-15)', () => {
  const repairing = base({ status: 'IN_REPAIR', sla: { planConfirmedAt: iso(SENT), pauses: [] } })
  it.each([
    ['còn hơn 4 giờ', '2026-12-02T15:29', []],
    ['còn đúng 4 giờ', '2026-12-02T15:30', ['SAP_QUA_HAN']],
    ['đúng hạn chưa phải quá hạn', '2026-12-03T10:00', ['SAP_QUA_HAN']],
    ['quá hạn 1 phút', '2026-12-03T10:01', ['QUA_HAN']],
  ])('%s', (_n, at, want) => expect(kinds(repairing, at)).toEqual(want))

  const waiting = (end?: string) =>
    base({ status: 'WAITING_PARTS', sla: { planConfirmedAt: iso(SENT), pauses: [{ reason: 'CHO_LINH_KIEN', start: iso(SENT), end }] } })
  it('chờ linh kiện: chưa đủ 3 ngày làm việc thì chưa báo, đủ 3 ngày thì báo', () => {
    expect(kinds(waiting(), '2026-12-03T09:59')).not.toContain('CHO_LINH_KIEN')
    expect(kinds(waiting(), '2026-12-03T10:00')).toContain('CHO_LINH_KIEN')
    expect(kinds(waiting(iso('2026-12-02T10:00')), '2026-12-03T10:00')).not.toContain('CHO_LINH_KIEN')
  })
})

describe('Bảo hành sau sửa chữa (PARAM-01)', () => {
  const done = (at: string, withoutRepair = false) => base({ status: 'COMPLETED', handover: { at, withoutRepair } as never })
  it('6 tháng từ ngày bàn giao, cuối tháng không tràn sang tháng sau', () => {
    expect(afterRepairWarrantyUntil(done('2026-03-15T03:00:00.000Z'))).toBe('2026-09-15T03:00:00.000Z')
    expect(afterRepairWarrantyUntil(done('2026-08-31T03:00:00.000Z'))).toBe('2027-02-28T03:00:00.000Z')
  })
  it('trả máy không sửa hoặc chưa hoàn tất thì không có', () => {
    expect(afterRepairWarrantyUntil(done('2026-03-15T03:00:00.000Z', true))).toBeUndefined()
    expect(afterRepairWarrantyUntil(base({ status: 'TESTING' }))).toBeUndefined()
  })
})
