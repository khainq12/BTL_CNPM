// Bước 6 – Bắt đầu và hoàn tất sửa.
import { type ReactNode, useState } from 'react'
import { useDb, useMe } from '@/api/hooks'
import * as api from '@/api/service'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { CancelButton, Field, FormDialog, SubmitButton } from '@/components/form-kit'
import { InfoList } from '@/components/woms'
import { type P, useCaseAction } from './shared'

export function StartRepair({ c, wo, onClose }: P) {
  const me = useMe()
  const m = useCaseAction(api.startRepair, 'Đã bắt đầu sửa', onClose)
  const lastDefect = c.qc.at(-1)?.defect
  const rows: [ReactNode, ReactNode][] = [
    ['Lệnh sửa chữa', <span className='font-mono tabular-nums'>{wo?.code ?? '—'}</span>],
    ['Số công việc', <span className='tabular-nums'>{wo?.tasks.length ?? 0} đầu việc</span>],
  ]
  if (c.status === 'REWORK') rows.push(['Lỗi QC gần nhất', lastDefect || '—'])
  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title={c.status === 'REWORK' ? 'Nhận xử lý lại' : `Bắt đầu sửa ${wo?.code}`}
      description={c.status === 'REWORK' ? `Lỗi QC ghi nhận: ${c.qc.at(-1)?.defect ?? '—'}` : 'Đã đủ điều kiện: có phương án xác nhận, được phân công, đã nhận đủ linh kiện (BR-13).'}
      onSubmit={() => m.mutate([me, c.id, c.version])}
      footer={
        <>
          <CancelButton onClick={onClose} />
          <SubmitButton type='submit' pending={m.isPending}>Bắt đầu</SubmitButton>
        </>
      }
    >
      <div className='bg-muted/50 rounded-md border p-3'>
        <InfoList rows={rows} />
      </div>
    </FormDialog>
  )
}

export function FinishRepair({ c, wo, onClose }: P) {
  const me = useMe()
  const db = useDb()
  // Phần đã nhận mà chưa dùng, chưa trả, chưa chờ trả (khớp finishRepair ở service).
  const remaining = (p: { issued: number; used: number; returned: number; returnPending: number }) => p.issued - p.used - p.returned - p.returnPending
  const [used, setUsed] = useState<Record<string, number>>(Object.fromEntries((wo?.parts ?? []).map((p) => [p.partId, remaining(p)])))
  const [note, setNote] = useState('')
  const m = useCaseAction(api.finishRepair, 'Đã chuyển kiểm tra chất lượng', onClose)
  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title='Hoàn tất sửa chữa'
      description='Ghi số linh kiện đã dùng. Phần chưa dùng sẽ chờ kho xác nhận nhận lại (BR-16).'
      onSubmit={() => m.mutate([me, c.id, c.version, used, note])}
      footer={
        <>
          <CancelButton onClick={onClose} />
          <SubmitButton type='submit' pending={m.isPending}>Chuyển QC</SubmitButton>
        </>
      }
    >
      {(wo?.parts ?? []).map((p) => {
        const part = db.parts.find((x) => x.id === p.partId)!
        const max = remaining(p)
        return (
          <Field key={p.partId} label={`${part.name} (đã nhận ${max})`}>
            {(id, desc, invalid) => <Input id={id} aria-describedby={desc} aria-invalid={invalid} type='number' min={0} max={max} className='w-24 tabular-nums' value={used[p.partId]} onChange={(e) => setUsed({ ...used, [p.partId]: Math.min(max, Math.max(0, Number(e.target.value))) })} />}
          </Field>
        )
      })}
      <Field label='Ghi chú kết quả sửa'>{(id, desc, invalid) => <Textarea id={id} aria-describedby={desc} aria-invalid={invalid} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
    </FormDialog>
  )
}
