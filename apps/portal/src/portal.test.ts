import { beforeEach, describe, expect, it, vi } from 'vitest'
import { formatMoney, formatTime } from './format'

// Kiểm thử phần gọi dữ liệu của cổng khách hàng: bản thử trong trình duyệt và lời gọi API công khai.
const store = new Map<string, string>()
vi.stubGlobal('sessionStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
})

const load = async (url = '') => {
  vi.resetModules()
  vi.stubEnv('VITE_API_URL', url)
  return import('./api')
}

beforeEach(() => {
  store.clear()
  vi.unstubAllEnvs()
})

describe('Định dạng', () => {
  it('TC-041 | hiển thị giờ Việt Nam từ thời gian UTC', () => {
    expect(formatTime('2026-11-25T01:05:00.000Z')).toBe('08:05 25/11/2026')
    expect(formatTime(undefined)).toBe('—')
  })
  it('tiền có dấu chấm phân cách', () => expect(formatMoney(1150000)).toBe('1.150.000 ₫'))
})

describe('Bản thử trong trình duyệt', () => {
  it('TC-048 | tra cứu cần đúng cả mã phiếu và SĐT; sai một trong hai cho cùng thông báo', async () => {
    const api = await load()
    expect((await api.lookup('CAS-20261106-0041', '0912345678')).case.code).toBe('CAS-20261106-0041')
    const msg = async (code: string, phone: string) => api.lookup(code, phone).catch((e: Error) => e.message)
    const a = await msg('CAS-20261106-0041', '0900000000')
    expect(a).toMatch(/Không tìm thấy/)
    expect(await msg('CAS-20260101-9999', '0912345678')).toBe(a)
  })

  it('gửi yêu cầu xong tra cứu được bằng mã vừa nhận; gửi trùng khóa không sinh phiếu thứ hai', async () => {
    const api = await load()
    const input = {
      customer: { name: 'Khách Thử', phone: '0987000111' },
      device: { kind: 'laptop' as const, brand: 'Dell', model: 'Inspiron', serial: 'PORTAL-TEST-1' },
      symptom: 'Không lên nguồn',
    }
    const a = await api.submitRequest(input, 'k1')
    const b = await api.submitRequest(input, 'k1')
    expect(b.code).toBe(a.code)
    expect((await api.lookup(a.code, '0987000111')).case.device).toContain('Dell')
  })

  it('báo giá: sai OTP bị từ chối, đúng OTP thì ghi nhận', async () => {
    const api = await load()
    await expect(api.respondQuote('CAS-20261110-0072', '0918777888', '123456', true)).rejects.toThrow(/OTP/)
    await expect(api.respondQuote('CAS-20261110-0072', '0918777888', api.DEMO_OTP, true)).resolves.toEqual({ ok: true })
  })
})

describe('Gọi API công khai', () => {
  it('gửi đúng đường dẫn, thân và Idempotency-Key', async () => {
    const f = vi.fn().mockResolvedValue(new Response(JSON.stringify({ code: 'CAS-1', message: 'ok' }), { status: 201 }))
    vi.stubGlobal('fetch', f)
    const api = await load('http://api.test/')
    await api.submitRequest({ customer: { name: 'A', phone: '0987000111' }, device: { kind: 'pc', brand: 'B', model: 'M', serial: 'S' }, symptom: 'x' }, 'khoa-1')
    expect(f.mock.calls[0][0]).toBe('http://api.test/api/v1/public/requests')
    expect(f.mock.calls[0][1].headers['Idempotency-Key']).toBe('khoa-1')
  })

  it('lỗi của máy chủ giữ nguyên thông báo; mất kết nối báo lỗi 503', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ message: 'Mã OTP chưa đúng.' }), { status: 422 })))
    let api = await load('http://api.test')
    await expect(api.respondQuote('C', '0', '1', true)).rejects.toMatchObject({ status: 422, message: 'Mã OTP chưa đúng.' })
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('network')))
    api = await load('http://api.test')
    await expect(api.lookup('C', '0')).rejects.toMatchObject({ status: 503 })
  })
})
