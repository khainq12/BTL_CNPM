import type { WarrantyCase } from '@woms/domain'

// Kết quả trả về sau mỗi lệnh trên phiếu: đủ để giao diện cập nhật và gửi version tiếp theo (EX-14).
export const brief = (c: WarrantyCase) => ({ id: c.id, code: c.code, version: c.version, status: c.status })
