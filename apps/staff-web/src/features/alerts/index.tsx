import { useState } from 'react'
import { useAction, useDb, useMe } from '@/api/hooks'
import * as api from '@/api/service'
import { fmtDateTime } from '@/domain/model/format'
import type { Alert } from '@/domain/model/types'
import { ALERT_LABEL, alertActions, canSeeAlert } from '@/domain/rules/alerts'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { CancelButton, Field, FormDialog, SubmitButton } from '@/components/form-kit'
import { CaseLink, Empty, Guard, PageShell, Pill, Section, useName } from '@/components/woms'

const ST = {
  MOI: ['Mới', 'wait'],
  CHUYEN_QUAN_LY: ['Chờ quản lý xử lý', 'warn'],
  DA_XU_LY: ['Đã xử lý', 'done'],
} as const

// Cảnh báo chậm trễ (BR-25): hệ thống sinh, điều phối viên / quản lý / CSKH ghi kết quả xử lý.
export function Alerts() {
  return (
    <Guard page='alerts'>
      <Inner />
    </Guard>
  )
}

type Open = { a: Alert; action: 'XU_LY' | 'CHUYEN_QUAN_LY' }

function Inner() {
  const db = useDb()
  const me = useMe()
  const [open, setOpen] = useState<Open | null>(null)
  const mine = db.alerts.filter((a) => canSeeAlert(me, a)).sort((a, b) => b.raisedAt.localeCompare(a.raisedAt))
  const active = mine.filter((a) => a.status !== 'DA_XU_LY')
  const done = mine.filter((a) => a.status === 'DA_XU_LY').slice(0, 50)
  return (
    <PageShell title='Cảnh báo' description='Hệ thống tự sinh khi có việc chậm. Ghi kết quả sau khi xử lý; hết chậm thì cảnh báo tự đóng.'>
      <Section title={`Đang mở (${active.length})`} flush>
        {active.length ? <Rows rows={active} onOpen={setOpen} /> : <Empty>Không có cảnh báo nào đang mở.</Empty>}
      </Section>
      <Section title='Đã xử lý gần đây' flush>
        {done.length ? <Rows rows={done} onOpen={setOpen} /> : <Empty>Chưa có cảnh báo nào được xử lý.</Empty>}
      </Section>
      {open && <ActDialog {...open} onClose={() => setOpen(null)} />}
    </PageShell>
  )
}

function Rows({ rows, onOpen }: { rows: Alert[]; onOpen: (o: Open) => void }) {
  const db = useDb()
  const me = useMe()
  const name = useName()
  return (
    <ul className='divide-y'>
      {rows.map((a) => {
        const c = db.cases.find((x) => x.id === a.caseId)
        const can = alertActions(me, a)
        return (
          <li key={a.id} className='flex flex-wrap items-start gap-x-4 gap-y-2 p-4 text-sm'>
            <div className='min-w-64 flex-1'>
              <div className='flex flex-wrap items-center gap-2'>
                <span className='font-medium'>{ALERT_LABEL[a.kind]}</span>
                {c && <CaseLink c={c} />}
                <Pill tone={ST[a.status][1]}>{a.autoClosed ? 'Tự đóng' : ST[a.status][0]}</Pill>
              </div>
              <p className='mt-1'>{a.detail}</p>
              {a.log.map((l, i) => (
                <p key={i} className={l.status === 'DA_XU_LY' ? 'mt-1 font-medium' : 'text-muted-foreground mt-1'}>
                  {l.status === 'DA_XU_LY' ? 'Kết quả' : 'Chuyển quản lý'}: {l.text}{' '}
                  <span className='text-muted-foreground text-xs font-normal'>
                    · {l.by === 'he-thong' ? 'Hệ thống' : name(l.by)}, {fmtDateTime(l.at)}
                  </span>
                </p>
              ))}
              <p className='text-muted-foreground mt-1 text-xs'>
                Báo lúc {fmtDateTime(a.raisedAt)}
                {a.dueAt ? ` · hạn ${fmtDateTime(a.dueAt)}` : ''}
              </p>
            </div>
            {can.length > 0 && (
              <div className='flex flex-wrap gap-2'>
                {can.includes('CHUYEN_QUAN_LY') && (
                  <Button size='sm' variant='outline' onClick={() => onOpen({ a, action: 'CHUYEN_QUAN_LY' })}>
                    Chuyển quản lý
                  </Button>
                )}
                <Button size='sm' onClick={() => onOpen({ a, action: 'XU_LY' })}>
                  Ghi kết quả
                </Button>
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}

function ActDialog({ a, action, onClose }: Open & { onClose: () => void }) {
  const db = useDb()
  const me = useMe()
  const [text, setText] = useState('')
  const [tried, setTried] = useState(false)
  const handle = action === 'XU_LY'
  const m = useAction(handle ? api.handleAlert : api.escalateAlert, { success: handle ? 'Đã ghi kết quả xử lý' : 'Đã chuyển quản lý', onDone: onClose })
  const code = db.cases.find((c) => c.id === a.caseId)?.code ?? ''
  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title={handle ? 'Ghi kết quả xử lý cảnh báo' : 'Chuyển cảnh báo cho quản lý'}
      description={`${code} – ${ALERT_LABEL[a.kind]}. ${a.detail}`}
      onSubmit={() => {
        setTried(true)
        if (text.trim()) m.mutate([me, a.id, text])
      }}
      footer={
        <>
          <CancelButton onClick={onClose} />
          <SubmitButton type='submit' pending={m.isPending}>
            {handle ? 'Lưu kết quả' : 'Chuyển quản lý'}
          </SubmitButton>
        </>
      }
    >
      <Field label={handle ? 'Kết quả xử lý' : 'Lý do vượt thẩm quyền'} required error={tried && !text.trim() && (handle ? 'Ghi kết quả xử lý.' : 'Ghi lý do chuyển quản lý.')}>
        {(id) => <Textarea id={id} rows={3} value={text} onChange={(e) => setText(e.target.value)} />}
      </Field>
    </FormDialog>
  )
}
