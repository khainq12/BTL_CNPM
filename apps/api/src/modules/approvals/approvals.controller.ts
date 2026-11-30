// Quản lý phê duyệt.
import { Body, Controller, HttpCode, Inject, Param, Post } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { commands as C, type User } from '@woms/domain'
import { Me, Roles } from '../../common/auth'
import { S, type B } from '../../common/schemas'
import { Doc, zp } from '../../common/zod'
import { StateStore } from '../../database/state-store'

@ApiTags('approvals')
@ApiBearerAuth()
@Controller('approvals')
export class ApprovalsController {
  constructor(@Inject(StateStore) private readonly store: StateStore) {}

  @Post(':id/decision')
  @HttpCode(204)
  @Roles('QL')
  @Doc('Quản lý duyệt/từ chối đề nghị: ngoại lệ, báo giá vượt ngưỡng, mua linh kiện, điều chỉnh kho, hủy phiếu, xem xét QC', S.decision)
  async decide(@Me() me: User, @Param('id') id: string, @Body(zp(S.decision)) b: B<'decision'>) {
    await this.store.execute({ approvalId: id }, (db) => C.decideApproval(db, me, id, b))
  }
}
