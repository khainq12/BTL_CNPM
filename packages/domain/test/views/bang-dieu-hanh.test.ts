import { beforeEach, describe, expect, it } from 'vitest'
import { dashboard } from '../../src/views/dashboard'
import type { Db } from '../../src/data/db'
import { Flow, newDb } from '../support/flow'

let db: Db

beforeEach(() => {
  db = newDb()
})

describe('Bảng điều hành (TV7)', () => {
  it('TC-057 | tỷ lệ sửa lại = số phiếu có QC không đạt / số phiếu đã qua QC', () => {
    const base = dashboard(db)
    new Flow(db).toTesting().qc(false, 'Lỗi').start().doTasks().finish().qc(true)
    new Flow(db).toTesting().qc(true)
    const k = dashboard(db)
    const qcd = db.cases.filter((c) => c.qc.length > 0)
    const reworked = qcd.filter((c) => c.reworkCount > 0 || c.qc.some((q) => !q.pass))
    expect(k.reworkRate).toBeCloseTo(reworked.length / qcd.length)
    expect(k.openCases).toBe(base.openCases + 2)
    expect(k.byStage.reduce((s, x) => s + x.count, 0)).toBe(k.openCases)
  })
})
