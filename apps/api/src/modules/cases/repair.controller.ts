// Phân công sửa, sửa chữa, đổi phương án (bước 6).
import { Body, Controller, HttpCode, Inject, Param, Post, Put } from '@nestjs/common'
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
export class CaseRepairController {
  constructor(@Inject(StateStore) private readonly store: StateStore) {}

  private run(me: User, id: string, fn: Parameters<StateStore['execute']>[1]) {
    return this.store.execute({ caseId: id }, fn).then((c) => brief(c as WarrantyCase))
  }

  @Put(':id/repair-assignment')
  @Roles('DP')
  @Doc('Phân công/đổi kỹ thuật viên sửa chữa, giữ lịch sử phân công (FR-04)', S.assign)
  assignRepair(@Me() me: User, @Param('id') id: string, @Body(zp(S.assign)) b: B<'assign'>) {
    return this.run(me, id, (db) => C.assignRepair(db, me, id, b.version, b.techId, b.reason))
  }

  @Post(':id/repair/start')
  @HttpCode(200)
  @Roles('KTV')
  @Doc('Bắt đầu sửa (cần nhận đủ linh kiện, BR-13)', S.versionOnly)
  startRepair(@Me() me: User, @Param('id') id: string, @Body(zp(S.versionOnly)) b: B<'versionOnly'>) {
    return this.run(me, id, (db) => C.startRepair(db, me, id, b.version))
  }

  @Post(':id/repair/finish')
  @HttpCode(200)
  @Roles('KTV')
  @Doc('Hoàn tất sửa, chuyển kiểm tra chất lượng (BR-19)', S.finishRepair)
  finishRepair(@Me() me: User, @Param('id') id: string, @Body(zp(S.finishRepair)) b: B<'finishRepair'>) {
    return this.run(me, id, (db) => C.finishRepair(db, me, id, b.version, b.used, b.note))
  }

  @Post(':id/plan-changes')
  @HttpCode(200)
  @Roles('KTV')
  @Doc('Đề xuất đổi phương án khi đang sửa (BR-12)', S.planChange)
  proposePlanChange(@Me() me: User, @Param('id') id: string, @Body(zp(S.planChange)) b: B<'planChange'>) {
    const { version, ...d } = b
    return this.run(me, id, (db) => C.proposePlanChange(db, me, id, version, d))
  }

  @Post(':id/plan-changes/current/review')
  @HttpCode(200)
  @Roles('CSKH')
  @Doc('CSKH xét đề xuất đổi phương án', S.planReview)
  reviewPlanChange(@Me() me: User, @Param('id') id: string, @Body(zp(S.planReview)) b: B<'planReview'>) {
    const { version, ...d } = b
    return this.run(me, id, (db) => C.reviewPlanChange(db, me, id, version, d))
  }

  @Post(':id/plan-changes/current/send-quote')
  @HttpCode(200)
  @Roles('CSKH')
  @Doc('Gửi báo giá bổ sung đã duyệt cho khách (tạm dừng hạn, PARAM-16)', S.versionOnly)
  sendPlanChangeQuote(@Me() me: User, @Param('id') id: string, @Body(zp(S.versionOnly)) b: B<'versionOnly'>) {
    return this.run(me, id, (db) => C.sendPlanChangeQuote(db, me, id, b.version))
  }

  @Post(':id/plan-changes/current/response')
  @HttpCode(200)
  @Roles('CSKH')
  @Doc('Ghi nhận khách đồng ý/từ chối báo giá bổ sung', S.planResponse)
  respondPlanChange(@Me() me: User, @Param('id') id: string, @Body(zp(S.planResponse)) b: B<'planResponse'>) {
    const { version, ...d } = b
    return this.run(me, id, (db) => C.respondPlanChange(db, me, id, version, d))
  }
}
