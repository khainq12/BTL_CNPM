import { cn } from '@/lib/utils'
import { CASE_STATUS } from '@/domain/model/statuses'
import type { WarrantyCase } from '@/domain/model/types'
import { Section, useName, UserAvatar } from '@/components/woms'

export function HistoryTab({ c }: { c: WarrantyCase }) {
  const name = useName()
  const events = c.events.slice().reverse()
  const day = (iso: string) => new Date(iso).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' })
  const time = (iso: string) => new Date(iso).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' })
  return (
    <Section title='Lịch sử xử lý' description='Không ai sửa được lịch sử (BR-28).'>
      <ol className='grid'>
        {events.map((e, i) => {
          const newDay = i === 0 || day(events[i - 1].at) !== day(e.at)
          return (
            <li key={i} className='grid'>
              {newDay && <div className={cn('text-muted-foreground mb-2 text-xs font-medium first-letter:uppercase', i > 0 && 'mt-3')}>{day(e.at)}</div>}
              <div className='relative grid grid-cols-[3rem_1.25rem_minmax(0,1fr)] gap-x-2 pb-4'>
                <time dateTime={e.at} className='text-muted-foreground pt-0.5 text-xs tabular-nums'>
                  {time(e.at)}
                </time>
                <span className='relative flex justify-center' aria-hidden>
                  {i < events.length - 1 && day(events[i + 1].at) === day(e.at) && <span className='bg-muted-foreground/30 absolute top-4 -bottom-4 w-px' />}
                  <span className={cn('mt-1 size-2.5 rounded-full ring-4 ring-card', e.to ? 'bg-primary' : 'bg-muted-foreground/50')} />
                </span>
                <div className='grid gap-0.5 text-sm'>
                  <div className='font-medium'>{e.action}</div>
                  {e.to && (
                    <div className='text-muted-foreground'>
                      {e.from ? `${CASE_STATUS[e.from].label} → ` : ''}
                      {CASE_STATUS[e.to].label}
                    </div>
                  )}
                  {e.note && <div>{e.note}</div>}
                  <div className='text-muted-foreground mt-0.5 flex items-center gap-1.5 text-xs'>
                    <UserAvatar id={e.by} className='size-5 text-[9px]' />
                    {name(e.by)}
                  </div>
                </div>
              </div>
            </li>
          )
        })}
      </ol>
    </Section>
  )
}
