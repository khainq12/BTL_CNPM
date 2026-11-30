// Đăng nhập, đổi mật khẩu. Việc so mật khẩu do lớp gọi làm (backend: bcrypt, NFR-01); ở đây chỉ áp quy tắc và ghi nhật ký.
import type { User } from '../model/types'
import type { Db } from '../data/db'
import { ApiError } from '../model/errors'
import { audit } from './_shared'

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
