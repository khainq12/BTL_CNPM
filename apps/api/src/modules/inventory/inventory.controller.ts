// Kho: nhập kho, đề nghị mua, đề nghị điều chỉnh tồn.
import { Body, Controller, HttpCode, Inject, Post } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { commands as C, type User } from '@woms/domain'
import { Me, Roles } from '../../common/auth'
import { S, type B } from '../../common/schemas'
import { Doc, zp } from '../../common/zod'
import { StateStore } from '../../database/state-store'

@ApiTags('inventory')
@ApiBearerAuth()
@Controller('inventory')
export class InventoryController {
  constructor(@Inject(StateStore) private readonly store: StateStore) {}

  @Post('stock-in')
  @HttpCode(204)
  @Roles('KHO')
  @Doc('Nhập kho; ghi nhận hàng về cho đề nghị mua đã duyệt (BR-17)', S.stockIn)
  async stockIn(@Me() me: User, @Body(zp(S.stockIn)) b: B<'stockIn'>) {
    await this.store.execute({}, (db) => C.stockIn(db, me, b.partId, b.qty, b.note, b.forPurchase))
  }

  @Post('purchase-requests')
  @HttpCode(204)
  @Roles('KHO')
  @Doc('Đề nghị mua linh kiện (quản lý duyệt)', S.purchase)
  async purchase(@Me() me: User, @Body(zp(S.purchase)) b: B<'purchase'>) {
    await this.store.execute({}, (db) => C.requestPurchase(db, me, b.partId, b.qty, b.reason))
  }

  @Post('adjustments')
  @HttpCode(204)
  @Roles('KHO')
  @Doc('Đề nghị điều chỉnh tồn sau kiểm kê, bắt buộc ghi nguyên nhân (BR-18)', S.adjust)
  async adjust(@Me() me: User, @Body(zp(S.adjust)) b: B<'adjust'>) {
    await this.store.execute({}, (db) => C.requestAdjust(db, me, b.partId, b.counted, b.reason))
  }
}
