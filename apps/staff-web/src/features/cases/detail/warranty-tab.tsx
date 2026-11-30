import { fmtDateTime } from '@/domain/model/format'
import { DECISION_LABEL } from '@/domain/model/catalog'
import type { WarrantyCase } from '@/domain/model/types'
import { quoteSchedule, waitingQuote } from '@/domain/rules/alerts'
import { InfoList, Pill, Section, useName } from '@/components/woms'
import { QuoteLines } from '../components/quote-table'

const QUOTE_STATUS = { CHO_DUYET: ['Chờ quản lý duyệt', 'wait'], DA_DUYET: ['Quản lý đã duyệt', 'info'], TU_CHOI_DUYET: ['Quản lý từ chối', 'bad'], DA_GUI: ['Đã gửi khách', 'wait'], KHACH_DONG_Y: ['Khách đồng ý', 'done'], KHACH_TU_CHOI: ['Khách từ chối', 'bad'] } as const

export function WarrantyTab({ c }: { c: WarrantyCase }) {
  const name = useName()
  const e = c.eligibility
  const waiting = waitingQuote(c)
  return (
    <div className='grid gap-4'>
      <Section title='Kết luận bảo hành'>
        {e ? (
          <InfoList
            rows={[
              ['Kết luận', DECISION_LABEL[e.decision]],
              ['Quy tắc', e.ruleCode],
              ['Lý do', e.reason],
              ['Chính sách', e.policyCode],
              ['Ngoại lệ', e.exceptionApproved === undefined ? '—' : e.exceptionApproved ? 'Quản lý đã duyệt' : 'Quản lý từ chối'],
              ['Người kết luận', `${name(e.by)} · ${fmtDateTime(e.at)}`],
            ]}
          />
        ) : (
          <p className='text-muted-foreground text-sm'>Chưa kết luận. CSKH kết luận sau khi có biên bản chẩn đoán.</p>
        )}
      </Section>
      {c.quotes
        .slice()
        .reverse()
        .map((q) => (
          <Section key={q.version} title={q.planChangeNo ? `Báo giá bổ sung v${q.version} (đổi phương án #${q.planChangeNo})` : `Báo giá v${q.version}`} actions={<Pill tone={QUOTE_STATUS[q.status][1]}>{QUOTE_STATUS[q.status][0]}</Pill>}>
            <QuoteLines items={q.items} labor={q.labor} total={q.total} />
            {waiting?.version === q.version && <ReminderPlan sentAt={waiting.sentAt} />}
            {q.confirmMethod && (
              <p className='text-muted-foreground mt-2 text-sm'>
                Xác nhận: {q.confirmMethod}
                {q.confirmNote ? ` · ${q.confirmNote}` : ''} · {fmtDateTime(q.respondedAt)}
              </p>
            )}
          </Section>
        ))}
    </div>
  )
}

// Lịch nhắc khách theo ngày làm việc (PARAM-18) và lúc CSKH phải gọi lại (PARAM-04).
function ReminderPlan({ sentAt }: { sentAt: string }) {
  const s = quoteSchedule(sentAt)
  const at = (ms: number) => fmtDateTime(new Date(ms).toISOString())
  return (
    <p className='text-muted-foreground mt-2 text-sm'>
      Gửi khách {fmtDateTime(sentAt)}. Hệ thống nhắc: {s.reminders.map((r) => `lần ${r.no} ${at(r.at)}`).join(', ')}. CSKH gọi lại từ {at(s.callAt)}.
    </p>
  )
}
