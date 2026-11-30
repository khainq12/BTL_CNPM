// Kiểm tra sơ bộ, chẩn đoán, kết luận bảo hành, báo giá (bước 2–5).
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
export class CaseWarrantyController {
  constructor(@Inject(StateStore) private readonly store: StateStore) {}

  private run(me: User, id: string, fn: Parameters<StateStore['execute']>[1]) {
    return this.store.execute({ caseId: id }, fn).then((c) => brief(c as WarrantyCase))
  }

  @Put(':id/precheck')
  @Roles('CSKH')
  @Doc('Ghi kết quả kiểm tra sơ bộ (RECEIVED → PRECHECK)', S.precheck)
  precheck(@Me() me: User, @Param('id') id: string, @Body(zp(S.precheck)) b: B<'precheck'>) {
    return this.run(me, id, (db) => C.savePrecheck(db, me, id, b.version, { warranty: b.warranty, note: b.note }))
  }

  @Post(':id/info-request')
  @HttpCode(200)
  @Roles('CSKH')
  @Doc('Yêu cầu khách bổ sung thông tin (PRECHECK → WAITING_INFORMATION)', S.reason)
  infoRequest(@Me() me: User, @Param('id') id: string, @Body(zp(S.reason)) b: B<'reason'>) {
    return this.run(me, id, (db) => C.requestInfo(db, me, id, b.version, b.reason))
  }

  @Post(':id/info-supplied')
  @HttpCode(200)
  @Roles('CSKH')
  @Doc('Khách đã bổ sung thông tin (WAITING_INFORMATION → PRECHECK)', S.note)
  infoSupplied(@Me() me: User, @Param('id') id: string, @Body(zp(S.note)) b: B<'note'>) {
    return this.run(me, id, (db) => C.infoSupplied(db, me, id, b.version, b.note))
  }

  @Put(':id/diagnosis-assignment')
  @Roles('DP')
  @Doc('Phân công/đổi kỹ thuật viên chẩn đoán (đổi phải ghi lý do, BR-11)', S.assign)
  assignDiagnosis(@Me() me: User, @Param('id') id: string, @Body(zp(S.assign)) b: B<'assign'>) {
    return this.run(me, id, (db) => C.assignDiagnosis(db, me, id, b.version, b.techId, b.reason))
  }

  @Put(':id/diagnosis')
  @Roles('KTV')
  @Doc('Nộp biên bản chẩn đoán (DIAGNOSING → ELIGIBILITY_REVIEW, C03)', S.diagnosis)
  diagnosis(@Me() me: User, @Param('id') id: string, @Body(zp(S.diagnosis)) b: B<'diagnosis'>) {
    const { version, ...d } = b
    return this.run(me, id, (db) => C.submitDiagnosis(db, me, id, version, d))
  }

  @Put(':id/eligibility')
  @Roles('CSKH')
  @Doc('Kết luận điều kiện bảo hành D1–D10; báo giá > 2.000.000 đ chờ quản lý duyệt (BR-05, BR-07)', S.eligibility)
  eligibility(@Me() me: User, @Param('id') id: string, @Body(zp(S.eligibility)) b: B<'eligibility'>) {
    const { version, ...d } = b
    return this.run(me, id, (db) => C.decideEligibility(db, me, id, version, d))
  }

  @Post(':id/quote/send')
  @HttpCode(200)
  @Roles('CSKH')
  @Doc('Gửi báo giá đã được quản lý duyệt cho khách', S.versionOnly)
  sendQuote(@Me() me: User, @Param('id') id: string, @Body(zp(S.versionOnly)) b: B<'versionOnly'>) {
    return this.run(me, id, (db) => C.sendApprovedQuote(db, me, id, b.version))
  }

  @Post(':id/quote/response')
  @HttpCode(200)
  @Roles('CSKH')
  @Doc('Ghi nhận khách đồng ý/từ chối báo giá (C08)', S.quoteResponse)
  quoteResponse(@Me() me: User, @Param('id') id: string, @Body(zp(S.quoteResponse)) b: B<'quoteResponse'>) {
    const { version, ...d } = b
    return this.run(me, id, (db) => C.recordQuoteResponse(db, me, id, version, d))
  }

  @Post(':id/return-conclusion')
  @HttpCode(200)
  @Roles('CSKH')
  @Doc('Kết luận trả thiết bị không sửa (BR-23)', S.returnConclusion)
  returnConclusion(@Me() me: User, @Param('id') id: string, @Body(zp(S.returnConclusion)) b: B<'returnConclusion'>) {
    return this.run(me, id, (db) => C.confirmReturn(db, me, id, b.version, { text: b.text, feeAgreed: b.feeAgreed }))
  }
}
