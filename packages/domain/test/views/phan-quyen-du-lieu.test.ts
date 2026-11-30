import { beforeEach, describe, expect, it } from 'vitest'
import { canViewCase, workspaceView } from '../../src/views/access'
import type { Db } from '../../src/data/db'
import { canSee } from '../../src/model/roles'
import { Flow, newDb, user } from '../support/flow'

let db: Db

beforeEach(() => {
  db = newDb()
})

describe('Phân quyền xem dữ liệu (NFR-01, AT-14)', () => {
  it('TC-046 | KTV chỉ xem phiếu được giao; kho chỉ xem phiếu đã có lệnh sửa chữa', () => {
    const f = new Flow(db).precheck().assignDiagnosis('u-ktv1')
    expect(canViewCase(user(db, 'ktv.an'), f.case)).toBe(true)
    expect(canViewCase(user(db, 'ktv.binh'), f.case)).toBe(false)
    expect(canViewCase(user(db, 'kho'), f.case)).toBe(false)
    expect(workspaceView(db, user(db, 'ktv.binh')).cases.some((c) => c.id === f.c.id)).toBe(false)
  })

  it('TC-054 | KTV/kho/QC không nhận SĐT, email khách; không ai nhận mật khẩu; nhật ký chỉ quản lý xem', () => {
    for (const u of ['ktv.an', 'kho', 'qc']) {
      const v = workspaceView(db, user(db, u))
      for (const c of v.customers) {
        expect(c.phone).toMatch(/^•+\d{3}$/)
        expect(c.email).toBeUndefined()
      }
      expect(v.audit).toHaveLength(0)
    }
    for (const u of ['tiepnhan', 'cskh', 'quanly']) expect(workspaceView(db, user(db, u)).users.every((x) => x.password === '')).toBe(true)
    expect(workspaceView(db, user(db, 'quanly')).audit.length).toBe(db.audit.length)
    expect(workspaceView(db, user(db, 'tiepnhan')).idempotency).toEqual({})
  })

  it('TC-045 | quyền vào trang theo ma trận 5.3', () => {
    expect(canSee('TN', 'intake')).toBe(true)
    expect(canSee('TN', 'approvals')).toBe(false)
    expect(canSee('KTV', 'users')).toBe(false)
    expect(canSee('QL', 'dashboard')).toBe(true)
    expect(canSee(undefined, 'inbox')).toBe(false)
  })
})
