import { fmtDateTime, fmtMoney } from '@/domain/model/format'
import type { WarrantyCase } from '@/domain/model/types'
import { Empty, InfoList, Section, useName } from '@/components/woms'

export function HandoverTab({ c }: { c: WarrantyCase }) {
  const name = useName()
  const h = c.handover
  return (
    <div className='grid gap-4'>
      {c.returnConclusion && (
        <Section title='Kết luận trả không sửa'>
          <InfoList rows={[['Kết luận', c.returnConclusion.text], ['Phí kiểm tra', c.returnConclusion.feeAgreed ? 'Khách đồng ý' : 'Không thu'], ['Người kết luận', `${name(c.returnConclusion.by)} · ${fmtDateTime(c.returnConclusion.at)}`]]} />
        </Section>
      )}
      {h ? (
        <Section title='Biên bản bàn giao'>
          <InfoList
            rows={[
              ['Người nhận', `${h.recipientName} · ${h.recipientPhone} (${h.relation === 'CHINH_CHU' ? 'chính chủ' : 'nhận hộ'})`],
              ['Xác thực', h.idNote],
              ['Đối chiếu', `${h.accessoriesOk ? 'Đủ phụ kiện' : 'Thiếu phụ kiện'}, ${h.conditionOk ? 'khách đã kiểm tra' : '—'}, ${h.signed ? 'đã ký' : 'chưa ký'}`],
              ['Phí kiểm tra', h.inspectionFee ? fmtMoney(h.inspectionFee) : 'Không'],
              ['Đánh giá', h.rating ? `${h.rating}/5${h.feedback ? ` · ${h.feedback}` : ''}` : 'Khách chưa đánh giá'],
              ['Nhân viên', `${name(h.by)} · ${fmtDateTime(h.at)}`],
            ]}
          />
        </Section>
      ) : (
        !c.returnConclusion && <Empty className='bg-card rounded-lg border'>Chưa bàn giao.</Empty>
      )}
    </div>
  )
}
