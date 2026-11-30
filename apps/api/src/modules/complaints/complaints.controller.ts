// Khiếu nại.
import { Body, Controller, HttpCode, Inject, Param, Patch, Post } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { commands as C, type User } from '@woms/domain'
import { Me, Roles } from '../../common/auth'
import { S, type B } from '../../common/schemas'
import { Doc, zp } from '../../common/zod'
import { StateStore } from '../../database/state-store'

@ApiTags('complaints')
@ApiBearerAuth()
@Controller('complaints')
export class ComplaintsController {
  constructor(@Inject(StateStore) private readonly store: StateStore) {}

  @Post()
  @HttpCode(204)
  @Roles('CSKH')
  @Doc('Tiếp nhận khiếu nại gắn với phiếu (EX-11, EX-12)', S.complaint)
  async create(@Me() me: User, @Body(zp(S.complaint)) b: B<'complaint'>) {
    await this.store.execute({ caseId: b.caseId }, (db) => C.createComplaint(db, me, b.caseId, b.content))
  }

  @Patch(':id')
  @HttpCode(204)
  @Roles('CSKH', 'QL')
  @Doc('Cập nhật xử lý khiếu nại', S.complaintUpdate)
  async update(@Me() me: User, @Param('id') id: string, @Body(zp(S.complaintUpdate)) b: B<'complaintUpdate'>) {
    await this.store.execute({ complaintId: id }, (db) => C.updateComplaint(db, me, id, b.status, b.resolution))
  }
}
