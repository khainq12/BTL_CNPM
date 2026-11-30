// Ngày nghỉ lễ (QL).
import type { User } from '../model/types'
import type { Db } from '../data/db'
import { ApiError } from '../model/errors'
import { audit, need } from './_shared'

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
