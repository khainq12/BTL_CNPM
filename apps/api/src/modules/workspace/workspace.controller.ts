// Dữ liệu làm việc của giao diện nhân viên, đã lọc theo vai trò.
import { Controller, Get, Inject } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { workspaceView, type User } from '@woms/domain'
import { Me } from '../../common/auth'
import { Doc } from '../../common/zod'
import { StateStore } from '../../database/state-store'

@ApiTags('workspace')
@ApiBearerAuth()
@Controller()
export class WorkspaceController {
  constructor(@Inject(StateStore) private readonly store: StateStore) {}

  @Get('workspace')
  @Doc(
    'Dữ liệu làm việc của tài khoản (đã lọc theo vai trò)',
    undefined,
    'KTV/kho/QC chỉ nhận phiếu được giao và không nhận SĐT/email khách; nhật ký thao tác chỉ quản lý nhận (AT-14, NFR-01).'
  )
  async workspace(@Me() me: User) {
    return workspaceView(await this.store.snapshot(), me)
  }
}
