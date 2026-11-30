// Danh sách, chi tiết, tiếp nhận và hủy phiếu (bước 1 quy trình 6.1).
import { Body, Controller, Get, Headers, HttpCode, Inject, Param, Post, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiHeader, ApiQuery, ApiTags } from '@nestjs/swagger'
import { ApiError, canViewCase, commands as C, workspaceView, type User, type WarrantyCase } from '@woms/domain'
import { Me, Roles } from '../../common/auth'
import { S, type B } from '../../common/schemas'
import { Doc, zp } from '../../common/zod'
import { StateStore } from '../../database/state-store'
import { brief } from './brief'

@ApiTags('cases')
@ApiBearerAuth()
@Controller('cases')
export class CasesController {
  constructor(@Inject(StateStore) private readonly store: StateStore) {}

  private run(me: User, id: string, fn: Parameters<StateStore['execute']>[1]) {
    return this.store.execute({ caseId: id }, fn).then((c) => brief(c as WarrantyCase))
  }

  @Get()
  @ApiQuery({ name: 'status', required: false })
  @ApiQuery({ name: 'q', required: false, description: 'Tìm theo mã phiếu, serial, tên/SĐT khách' })
  @Doc('Danh sách phiếu tài khoản được xem')
  async list(@Me() me: User, @Query('status') status?: string, @Query('q') q?: string) {
    const db = workspaceView(await this.store.snapshot({ auditLimit: 0, stockMoveLimit: 0 }), me)
    const needle = (q ?? '').trim().toLowerCase()
    return db.cases
      .filter((c) => !status || c.status === status)
      .filter((c) => {
        if (!needle) return true
        const cu = db.customers.find((x) => x.id === c.customerId)
        const d = db.devices.find((x) => x.id === c.deviceId)
        return [c.code, d?.serial, cu?.name, cu?.phone].some((v) => v?.toLowerCase().includes(needle))
      })
      .map((c) => ({ ...brief(c), createdAt: c.createdAt, customerId: c.customerId, deviceId: c.deviceId, symptom: c.symptom }))
  }

  @Get(':id')
  @Doc('Chi tiết phiếu (403 nếu vai trò không được xem phiếu này, AT-14)')
  async get(@Me() me: User, @Param('id') id: string) {
    const db = await this.store.snapshot({ auditLimit: 0, stockMoveLimit: 0 })
    const c = db.cases.find((x) => x.id === id || x.code === id)
    if (!c) throw new ApiError(404, 'Không tìm thấy phiếu.')
    const wo = db.workOrders.find((w) => w.caseId === c.id)
    if (!canViewCase(me, c, wo)) throw new ApiError(403, 'Bạn không được giao xử lý phiếu này.')
    const view = workspaceView({ ...db, cases: [c], workOrders: wo ? [wo] : [] }, me)
    return {
      case: view.cases[0],
      workOrder: view.workOrders[0],
      customer: view.customers.find((x) => x.id === c.customerId),
      device: view.devices.find((x) => x.id === c.deviceId),
    }
  }

  @Post()
  @Roles('TN')
  @ApiHeader({ name: 'Idempotency-Key', required: true, description: 'Gửi lại cùng khóa không tạo phiếu thứ hai (EX-13)' })
  @Doc('Tạo phiếu tiếp nhận tại quầy (FR-01, BR-02)', S.intake)
  async create(@Me() me: User, @Body(zp(S.intake)) b: B<'intake'>, @Headers('idempotency-key') key = '') {
    const serial = b.device.serial.trim()
    const c = await this.store.execute(
      { idempotencyKey: key.trim(), intake: { phone: b.customer.phone.trim(), serial, customerId: b.customerId, deviceId: b.deviceId } },
      (db) => C.createCase(db, me, b as C.IntakeInput, key)
    )
    return brief(c)
  }

  @Post(':id/accept-online')
  @HttpCode(200)
  @Roles('TN')
  @Doc('Nhận máy của yêu cầu trực tuyến, lập biên nhận (PENDING_ACCEPT → RECEIVED)', S.acceptOnline)
  acceptOnline(@Me() me: User, @Param('id') id: string, @Body(zp(S.acceptOnline)) b: B<'acceptOnline'>) {
    return this.run(me, id, (db) => C.acceptOnline(db, me, id, b.version, b))
  }

  @Post(':id/cancel-request')
  @HttpCode(200)
  @Roles('TN', 'CSKH')
  @Doc('Đề nghị hủy phiếu (quản lý duyệt)', S.reason)
  cancel(@Me() me: User, @Param('id') id: string, @Body(zp(S.reason)) b: B<'reason'>) {
    return this.run(me, id, (db) => C.requestCancel(db, me, id, b.version, b.reason))
  }
}
