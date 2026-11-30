import { expect } from 'vitest'
import { ApiError } from '../../src/model/errors'

// Lệnh phải báo lỗi nghiệp vụ đúng mã HTTP (và đúng nội dung nếu nêu).
export const fails = (fn: () => unknown, status: number, msg?: RegExp) => {
  try {
    fn()
  } catch (e) {
    expect(e).toBeInstanceOf(ApiError)
    expect((e as ApiError).status).toBe(status)
    if (msg) expect((e as ApiError).message).toMatch(msg)
    return e as ApiError
  }
  throw new Error(`Lệnh không báo lỗi ${status} như mong đợi`)
}
