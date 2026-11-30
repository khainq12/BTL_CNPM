import { beforeEach, describe, expect, it } from 'vitest'
import type { Db } from '../../src/data/db'
import { isTransition, TRANSITIONS } from '../../src/model/statuses'
import { Flow, newDb } from '../support/flow'

let db: Db

beforeEach(() => {
  db = newDb()
})

describe('Bảng chuyển trạng thái 6.2', () => {
  it('có đúng 29 bước; không có bước nào rời khỏi phiếu đã đóng', () => {
    expect(TRANSITIONS).toHaveLength(29)
    expect(TRANSITIONS.some((t) => t.from === 'COMPLETED' || t.from === 'CANCELLED')).toBe(false)
  })

  it('mọi bước chuyển thực tế trên luồng chính đều có trong bảng', () => {
    const f = new Flow(db).toTesting().qc(false, 'lỗi').start().doTasks().finish().qc(true).handover()
    const moves = f.case.events.filter((e) => e.from && e.to)
    expect(moves.length).toBeGreaterThan(9)
    for (const e of moves) expect(isTransition(e.from!, e.to!), `${e.from} → ${e.to}`).toBe(true)
  })
})
