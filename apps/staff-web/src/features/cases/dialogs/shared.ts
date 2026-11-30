// Phần dùng chung của các hộp thoại thao tác trên phiếu.
import { useAction } from '@/api/hooks'
import type { WarrantyCase, WorkOrder } from '@/domain/model/types'

export type P = { c: WarrantyCase; wo?: WorkOrder; onClose: () => void }

export function useCaseAction<A extends unknown[]>(fn: (...a: A) => Promise<unknown>, success: string, onClose: () => void) {
  return useAction(fn, { success, onDone: onClose })
}
