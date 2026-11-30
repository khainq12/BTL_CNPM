# Cổng khách hàng (TV7)

React 19 + Vite. Khách tra cứu phiếu, gửi yêu cầu và trả lời báo giá bằng OTP. Không cần tài khoản.

| File | Vai trò |
| --- | --- |
| `src/api.ts` | Gọi `/api/v1/public/*`. Không đặt `VITE_API_URL` thì dùng dữ liệu thử trong trình duyệt |
| `src/pages/Lookup.tsx` | Tra cứu, trả lời báo giá |
| `src/pages/Request.tsx` | Gửi yêu cầu |
| `src/format.ts` | Định dạng giờ, tiền |
| `src/portal.test.ts` | Kiểm thử `api.ts` và `format.ts` |

```bash
npm run dev:portal               # http://localhost:5174
npm run test -w @woms/portal
```

Bản mẫu ban đầu của Tường Anh: `reference/tv7-tuong-anh`. Phần tính SLA nay ở `packages/domain/src/rules/sla.ts`.
