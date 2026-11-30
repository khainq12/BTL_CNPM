// Linh kiện, công việc và nhật ký của lệnh sửa chữa.
import { Body, Controller, HttpCode, Inject, Param, Patch, Post } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { commands as C, type User } from '@woms/domain'
import { Me, Roles } from '../../common/auth'
import { S, type B } from '../../common/schemas'
import { Doc, zp } from '../../common/zod'
import { StateStore } from '../../database/state-store'

@ApiTags('work-orders')
@ApiBearerAuth()
@Controller('work-orders')
export class WorkOrdersController {
  constructor(@Inject(StateStore) private readonly store: StateStore) {}

  @Post(':id/reserve')
  @HttpCode(204)
  @Roles('KHO')
  @Doc('Giữ linh kiện khả dụng cho lệnh sửa chữa (BR-14: không giữ vượt tồn khả dụng)')
  async reserve(@Me() me: User, @Param('id') id: string) {
    await this.store.execute({ woId: id }, (db) => C.reserveParts(db, me, id))
  }

  @Post(':id/shortage')
  @HttpCode(204)
  @Roles('KHO')
  @Doc('Báo thiếu linh kiện, tự tạo đề nghị mua phần không có sẵn (EX-05)', S.shortage)
  async shortage(@Me() me: User, @Param('id') id: string, @Body(zp(S.shortage)) b: B<'shortage'>) {
    await this.store.execute({ woId: id }, (db) => C.markShortage(db, me, id, b.note))
  }

  @Post(':id/issue')
  @HttpCode(204)
  @Roles('KHO')
  @Doc('Cấp phát linh kiện đã giữ cho kỹ thuật viên, ghi biến động kho (BR-15)')
  async issue(@Me() me: User, @Param('id') id: string) {
    await this.store.execute({ woId: id }, (db) => C.issueParts(db, me, id))
  }

  @Post(':id/parts/:partId/return')
  @HttpCode(204)
  @Roles('KHO')
  @Doc('Nhận lại linh kiện chưa dùng (BR-16, EX-16)')
  async partReturn(@Me() me: User, @Param('id') id: string, @Param('partId') partId: string) {
    await this.store.execute({ woId: id }, (db) => C.confirmPartReturn(db, me, id, partId))
  }

  @Patch(':id/tasks/:taskId/toggle')
  @HttpCode(204)
  @Roles('KTV')
  @Doc('Đánh dấu hoàn thành/mở lại một công việc của lệnh sửa chữa')
  async toggle(@Me() me: User, @Param('id') id: string, @Param('taskId') taskId: string) {
    await this.store.execute({ woId: id }, (db) => C.toggleTask(db, me, id, taskId))
  }

  @Post(':id/logs')
  @HttpCode(204)
  @Roles('KTV')
  @Doc('Ghi nhật ký sửa chữa', S.woLog)
  async log(@Me() me: User, @Param('id') id: string, @Body(zp(S.woLog)) b: B<'woLog'>) {
    await this.store.execute({ woId: id }, (db) => C.addWoLog(db, me, id, b.text))
  }
}
