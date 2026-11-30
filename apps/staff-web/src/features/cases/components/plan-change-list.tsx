// Danh sách đề xuất đổi phương án trên trang chi tiết.
import { useDb } from '@/api/hooks'
import { fmtDateTime, fmtMinutes, fmtMoney } from '@/domain/model/format'
import type { PlanChange, WarrantyCase } from '@/domain/model/types'
import { InfoList, Pill, Section, useName } from '@/components/woms'

export const CHANGE_STATUS: Record<PlanChange['status'], [string, 'wait' | 'info' | 'done' | 'bad']> = {
  CHO_CSKH: ['Chờ CSKH xét', 'wait'],
  CHO_DUYET: ['Chờ quản lý duyệt báo giá', 'wait'],
  CHO_GUI: ['Chờ gửi báo giá bổ sung', 'info'],
  CHO_KHACH: ['Chờ khách xác nhận', 'wait'],
  DA_AP_DUNG: ['Đã áp dụng', 'done'],
  TU_CHOI: ['Không áp dụng', 'bad'],
}

export function ChangeSummary({ ch }: { ch: PlanChange }) {
  const db = useDb()
  const name = useName()
  return (
    <InfoList
      rows={[
        ['Lỗi mới phát hiện', ch.finding],
        ['Phương án cũ', ch.oldPlan || '—'],
        ['Phương án mới', ch.newPlan],
        ['Công việc thêm', ch.addTasks.map((t) => `${t.title} (${fmtMinutes(t.minutes)})`).join('; ') || 'Không'],
        ['Linh kiện thêm', ch.addParts.map((p) => `${db.parts.find((x) => x.id === p.partId)?.name} × ${p.qty}`).join('; ') || 'Không'],
        ['Tiền công ước tính', <span className='tabular-nums'>{ch.extraLabor ? fmtMoney(ch.extraLabor) : '—'}</span>],
        [
          'Đề xuất',
          <>
            {name(ch.proposedBy)} · <span className='tabular-nums'>{fmtDateTime(ch.proposedAt)}</span>
          </>,
        ],
      ]}
    />
  )
}

export function PlanChangeList({ c }: { c: WarrantyCase }) {
  const name = useName()
  if (!c.planChanges?.length) return null
  return (
    <>
      {c.planChanges
        .slice()
        .reverse()
        .map((ch) => (
          <Section key={ch.id} title={`Đề xuất đổi phương án #${ch.no}`} actions={<Pill tone={CHANGE_STATUS[ch.status][1]}>{CHANGE_STATUS[ch.status][0]}</Pill>}>
            <ChangeSummary ch={ch} />
            {(ch.reviewNote || ch.outcome) && (
              <div className='mt-3 grid gap-1 border-t pt-3 text-sm'>
                {ch.reviewNote && (
                  <p>
                    CSKH: {ch.charge === 'MIEN_PHI' ? 'trong phạm vi bảo hành. ' : ch.charge === 'CO_PHI' ? `báo giá bổ sung v${ch.quoteVersion}. ` : ''}
                    {ch.reviewNote} <span className='text-muted-foreground text-xs'>· {name(ch.reviewedBy)}</span>
                  </p>
                )}
                {ch.outcome && <p className='font-medium'>{ch.outcome}</p>}
              </div>
            )}
          </Section>
        ))}
    </>
  )
}
