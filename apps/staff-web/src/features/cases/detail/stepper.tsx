import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'
import { fmtDateTime, fmtDayMonth } from '@/domain/model/format'
import { CASE_STATUS, STAGES } from '@/domain/model/statuses'
import type { WarrantyCase } from '@/domain/model/types'
import { useName } from '@/components/woms'

export function Stepper({ c }: { c: WarrantyCase }) {
  const name = useName()
  const idx = STAGES.findIndex((s) => s.statuses.includes(c.status))
  // Lúc phiếu vào mỗi bước: lần đầu chuyển sang một trạng thái của bước đó (bước đầu là lúc tạo phiếu).
  const entered = STAGES.map((s, i) => (i === 0 ? { at: c.createdAt, by: c.receivedBy } : c.events.find((e) => e.to && s.statuses.includes(e.to))))
  if (c.status === 'CANCELLED')
    return (
      <div className='bg-muted/60 rounded-xl border px-4 py-3 text-sm'>
        <span className='font-medium'>Phiếu đã hủy:</span> {c.cancelReason}
      </div>
    )
  const finished = c.status === 'COMPLETED'
  // Bước hiện tại mang màu của trạng thái khi phiếu đang chờ, vướng hay phải làm lại; bình thường dùng màu chính.
  const curTone = { wait: 'border-amber-500 text-amber-700 ring-amber-500/20 dark:text-amber-300', warn: 'border-orange-500 text-orange-700 ring-orange-500/20 dark:text-orange-300', bad: 'border-red-500 text-red-700 ring-red-500/20 dark:text-red-300' }[CASE_STATUS[c.status].tone as string] ?? 'border-primary text-primary ring-primary/20'
  return (
    <div className='bg-card overflow-x-auto rounded-xl border px-4 py-3'>
      <ol className='grid min-w-[44rem] grid-cols-8' aria-label='Tiến trình phiếu'>
        {STAGES.map((s, i) => {
          const done = i < idx || finished
          const cur = i === idx && !finished
          return (
            <li key={s.label} className='relative flex flex-col items-center gap-1.5 text-center text-xs' aria-current={cur ? 'step' : undefined}>
              {i > 0 && <span className={cn('absolute top-3 right-1/2 h-0.5 w-full -translate-y-1/2', i <= idx || finished ? 'bg-primary' : 'bg-border')} aria-hidden />}
              <span
                className={cn(
                  'relative z-10 flex size-6 items-center justify-center rounded-full border-2 text-[11px] font-semibold tabular-nums',
                  done && 'border-primary bg-primary text-primary-foreground',
                  cur && cn('bg-card ring-4', curTone),
                  !done && !cur && 'border-border bg-card text-muted-foreground'
                )}
              >
                {done ? <Check className='size-3.5' strokeWidth={3} aria-hidden /> : i + 1}
              </span>
              <span className={cn('px-1 leading-tight', cur ? 'text-foreground font-semibold' : done ? 'text-foreground' : 'text-muted-foreground')}>{s.label}</span>
              {(done || cur) && entered[i] && (
                <time dateTime={entered[i].at} title={`Vào bước lúc ${fmtDateTime(entered[i].at)}${entered[i].by ? `, ${name(entered[i].by)}` : ''}`} className='text-muted-foreground -mt-1 text-xs tabular-nums'>
                  {fmtDayMonth(entered[i].at)}
                </time>
              )}
              <span className='sr-only'>{done ? '(đã xong)' : cur ? '(bước hiện tại)' : '(chưa tới)'}</span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
