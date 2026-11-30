import { useState } from 'react'
import { cn } from '@/lib/utils'
import { useAction, useMe } from '@/api/hooks'
import * as api from '@/api/service'
import { currentPlan, openChange } from '@/domain/rules/plan-change'
import { fmtDateTime, fmtMinutes } from '@/domain/model/format'
import type { WarrantyCase, WorkOrder } from '@/domain/model/types'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Pill, Section, useName } from '@/components/woms'
import { WoParts } from '@/features/inventory/wo-parts'
import { PlanChangeList } from '../components/plan-change-list'

export function WoTab({ c, wo }: { c: WarrantyCase; wo: WorkOrder }) {
  const me = useMe()
  const name = useName()
  const toggle = useAction(api.toggleTask)
  const addLog = useAction(api.addWoLog, { success: 'Đã ghi nhật ký' })
  const [log, setLog] = useState('')
  const mine = me.role === 'KTV' && wo.technicianId === me.id && c.status === 'IN_REPAIR'
  return (
    <div className='grid gap-4'>
      <Section
        title={<span className='tabular-nums'>{wo.code}</span>}
        actions={
          <Pill tone={wo.tasks.length && wo.tasks.every((t) => t.done) ? 'done' : 'neutral'}>
            <span className='tabular-nums'>
              {wo.tasks.filter((t) => t.done).length}/{wo.tasks.length}
            </span>{' '}
            việc xong
          </Pill>
        }
        description={`Kỹ thuật viên: ${name(wo.technicianId)} · Lập ${fmtDateTime(wo.createdAt)}${wo.startedAt ? ` · Bắt đầu ${fmtDateTime(wo.startedAt)}` : ''}`}>
        <p className='mb-3 text-sm'>
          <span className='text-muted-foreground'>Phương án hiện hành: </span>
          {currentPlan(c) || '—'}
        </p>
        {mine && openChange(c) && (
          <Alert variant='warning' role='status' className='mb-3'>
            <AlertDescription>Đang chờ xác nhận đổi phương án, tạm ngừng đánh dấu công việc (BR-12).</AlertDescription>
          </Alert>
        )}
        <ul className='-mx-2 grid gap-0.5'>
          {wo.tasks.map((t) => (
            <li key={t.id}>
              {/* Cả dòng bấm được để đánh dấu, không cần nhắm đúng ô 16px. */}
              <label className='hover:bg-accent/40 flex cursor-pointer items-center gap-3 rounded-md px-2 py-1.5 text-sm has-[:disabled]:cursor-default has-[:disabled]:hover:bg-transparent'>
                <Checkbox checked={t.done} disabled={!mine || !!openChange(c) || toggle.isPending} onCheckedChange={() => toggle.mutate([me, wo.id, t.id])} aria-label={t.title} />
                <span className={cn('flex-1', t.done && 'text-muted-foreground line-through')}>{t.title}</span>
                <span className='text-muted-foreground text-xs tabular-nums'>{fmtMinutes(t.minutes)}</span>
              </label>
            </li>
          ))}
        </ul>
      </Section>
      <div id='wo-parts' className='scroll-mt-20'>
        <Section title='Linh kiện'>
          <WoParts wo={wo} />
        </Section>
      </div>
      <PlanChangeList c={c} />
      <Section title='Nhật ký sửa chữa'>
        {mine && (
          <form
            className='mb-3 flex gap-2'
            onSubmit={(e) => {
              e.preventDefault()
              if (log.trim()) addLog.mutate([me, wo.id, log], { onSuccess: () => setLog('') })
            }}
          >
            <Input aria-label='Ghi nhật ký' value={log} onChange={(e) => setLog(e.target.value)} placeholder='VD: Đã thay keo tản nhiệt, nhiệt độ ổn định 65°C' />
            <Button type='submit' variant='outline' disabled={addLog.isPending}>
              Ghi
            </Button>
          </form>
        )}
        {wo.logs.length === 0 ? (
          <p className='text-muted-foreground text-sm'>Chưa có ghi chép.</p>
        ) : (
          <ul className='grid divide-y text-sm'>
            {wo.logs
              .slice()
              .reverse()
              .map((l, i) => (
                <li key={i} className='py-2 first:pt-0 last:pb-0'>
                  {l.text}
                  <div className='text-muted-foreground text-xs'>
                    {name(l.by)} · {fmtDateTime(l.at)}
                  </div>
                </li>
              ))}
          </ul>
        )}
      </Section>
      {wo.assignHistory.length > 1 && (
        <Section title='Lịch sử phân công'>
          <ul className='grid gap-1 text-sm'>
            {wo.assignHistory.map((h, i) => (
              <li key={i}>
                {h.from ? `${name(h.from)} → ` : ''}
                {name(h.to)}
                {h.reason ? `: ${h.reason}` : ''} <span className='text-muted-foreground text-xs'>· {fmtDateTime(h.at)}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  )
}
