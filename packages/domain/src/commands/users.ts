// Tài khoản và phân quyền (QL).
import type { User } from '../model/types'
import type { Db } from '../data/db'
import { ApiError } from '../model/errors'
import { audit, clean, need, uid } from './_shared'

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
