import { beforeEach, describe, expect, it } from 'vitest'
import * as C from '../../src/commands'
import type { Db } from '../../src/data/db'
import { Flow, newDb, user } from '../support/flow'
import { fails } from '../support/fails'

let db: Db

beforeEach(() => {
  db = newDb()
})

describe('Kiểm tra dữ liệu biên bản chẩn đoán và phương án', () => {
  it.each([
    ['số lượng âm', { parts: [{ partId: 'p1', qty: -5 }] }, /số nguyên/],
    ['số lượng lẻ', { parts: [{ partId: 'p1', qty: 1.5 }] }, /số nguyên/],
    ['số lượng 0', { parts: [{ partId: 'p1', qty: 0 }] }, /số nguyên/],
    ['linh kiện không tồn tại', { parts: [{ partId: 'khong-co', qty: 1 }] }, /danh mục kho/],
    [
      'linh kiện khai hai dòng',
      {
        parts: [
          { partId: 'p1', qty: 1 },
          { partId: 'p1', qty: 1 },
        ],
      },
      /một dòng/,
    ],
    ['tiền công âm', { laborEstimate: -100_000 }, /Tiền công/],
    ['công việc không tên', { tasks: [{ title: '  ', minutes: 10 }] }, /Tên công việc/],
    ['thời gian âm', { tasks: [{ title: 'Thay pin', minutes: -1 }] }, /Thời gian/],
    ['nguyên nhân trống', { cause: ' \u200b ' }, /nguyên nhân/],
  ])('từ chối biên bản có %s', (_name, over, msg) => {
    const f = new Flow(db).precheck().assignDiagnosis()
    fails(() => f.diagnose(over as never), 422, msg)
    expect(f.case.diagnosis).toBeUndefined()
  })

  it('BR-12 | đề xuất đổi phương án cũng kiểm số lượng, linh kiện và tiền công', () => {
    const f = new Flow(db).toEligibility().free().assignRepair().start()
    const base = { finding: 'a', newPlan: 'b', addTasks: [], addParts: [], extraLabor: 0 }
    for (const over of [
      { addParts: [{ partId: 'p1', qty: 0.5 }] },
      { addParts: [{ partId: 'x', qty: 1 }] },
      { extraLabor: -1 },
      { addTasks: [{ title: '', minutes: 1 }] },
    ])
      fails(() => C.proposePlanChange(db, user(db, 'ktv.an'), f.c.id, f.v, { ...base, ...over }), 422)
  })

  it('BR-30 | đề nghị hủy phiếu phải ghi lý do', () => {
    const f = new Flow(db)
    fails(() => C.requestCancel(db, user(db, 'tiepnhan'), f.c.id, f.v, '  '), 422, /lý do hủy/)
  })

  it('BR-18 | không điều chỉnh tồn xuống dưới số đang giữ cho lệnh sửa chữa', () => {
    const p3 = db.parts.find((p) => p.id === 'p3')!
    expect(p3.reserved).toBeGreaterThan(0)
    C.requestAdjust(db, user(db, 'kho'), 'p3', 0, 'Đếm lại')
    const ap = db.approvals[0]
    fails(() => C.decideApproval(db, user(db, 'quanly'), ap.id, { approve: true, note: '' }), 422, /đang giữ/)
    expect(ap.status).toBe('CHO_DUYET')
  })
})
