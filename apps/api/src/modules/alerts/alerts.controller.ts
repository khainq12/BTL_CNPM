// Cảnh báo chậm trễ: xem, ghi kết quả xử lý, chuyển quản lý (BR-25). Cảnh báo do tiến trình nền sinh ra (jobs/outbox.worker.ts).
import { Body, Controller, Get, HttpCode, Inject, Param, Post } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { canSeeAlert, commands as C, type User } from '@woms/domain'
import { Me, Roles } from '../../common/auth'
import { S, type B } from '../../common/schemas'
import { Doc, zp } from '../../common/zod'
import * as M from '../../database/mappers'
import { PrismaService } from '../../database/prisma.service'
import { StateStore } from '../../database/state-store'

@ApiTags('alerts')
@ApiBearerAuth()
@Controller('alerts')
export class AlertsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(StateStore) private readonly store: StateStore
  ) {}

  @Get()
  @Roles('CSKH', 'DP', 'QL')
  @Doc('Cảnh báo vai trò được nhận: điều phối và quản lý nhận cảnh báo hạn, linh kiện; CSKH nhận cảnh báo báo giá')
  async list(@Me() me: User) {
    const rows = await this.prisma.alert.findMany({ orderBy: { raisedAt: 'desc' }, take: 500 })
    return rows.map(M.alertFromRow).filter((a) => canSeeAlert(me, a))
  }

  @Post(':id/handle')
  @HttpCode(204)
  @Roles('CSKH', 'DP', 'QL')
  @Doc('Ghi kết quả xử lý và đóng cảnh báo', S.alertNote)
  async handle(@Me() me: User, @Param('id') id: string, @Body(zp(S.alertNote)) b: B<'alertNote'>) {
    await this.store.execute({ alertId: id }, (db) => C.handleAlert(db, me, id, b.note))
  }

  @Post(':id/escalate')
  @HttpCode(204)
  @Roles('DP')
  @Doc('Điều phối viên chuyển cảnh báo vượt thẩm quyền cho quản lý', S.alertNote)
  async escalate(@Me() me: User, @Param('id') id: string, @Body(zp(S.alertNote)) b: B<'alertNote'>) {
    await this.store.execute({ alertId: id }, (db) => C.escalateAlert(db, me, id, b.note))
  }
}
