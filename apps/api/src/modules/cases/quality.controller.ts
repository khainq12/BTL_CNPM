// Kiểm tra chất lượng và bàn giao (bước 7–8).
import { Body, Controller, HttpCode, Inject, Param, Post } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { commands as C, type User, type WarrantyCase } from '@woms/domain'
import { Me, Roles } from '../../common/auth'
import { S, type B } from '../../common/schemas'
import { Doc, zp } from '../../common/zod'
import { StateStore } from '../../database/state-store'
import { brief } from './brief'

@ApiTags('cases')
@ApiBearerAuth()
@Controller('cases')
export class CaseQualityController {
  constructor(@Inject(StateStore) private readonly store: StateStore) {}

  private run(me: User, id: string, fn: Parameters<StateStore['execute']>[1]) {
    return this.store.execute({ caseId: id }, fn).then((c) => brief(c as WarrantyCase))
  }

  @Post(':id/qc')
  @HttpCode(200)
  @Roles('QC')
  @Doc('Ghi kết quả kiểm tra chất lượng theo danh mục bắt buộc (BR-20); sửa lại tối đa 2 lần (PARAM-10)', S.qc)
  qc(@Me() me: User, @Param('id') id: string, @Body(zp(S.qc)) b: B<'qc'>) {
    return this.run(me, id, (db) => C.submitQc(db, me, id, b.version, b.items, b.defect, b.photos))
  }

  @Post(':id/handover')
  @HttpCode(200)
  @Roles('TN')
  @Doc('Bàn giao thiết bị có xác nhận của người nhận (BR-23, BR-24)', S.handover)
  handover(@Me() me: User, @Param('id') id: string, @Body(zp(S.handover)) b: B<'handover'>) {
    const { version, ...d } = b
    return this.run(me, id, (db) => C.handover(db, me, id, version, d))
  }
}
