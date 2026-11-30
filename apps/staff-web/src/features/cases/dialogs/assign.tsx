// Bước 3 và 6 – Giao hoặc đổi kỹ thuật viên.
import { useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useDb, useMe } from '@/api/hooks'
import * as api from '@/api/service'
import { PARAMS } from '@/domain/model/params'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Input } from '@/components/ui/input'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { CancelButton, Field, FormDialog, radioCardClass, SubmitButton } from '@/components/form-kit'
import { techLoad } from '../logic'
import { type P, useCaseAction } from './shared'

export function Assign({ c, wo, onClose, kind }: P & { kind: 'diagnosis' | 'repair' }) {
  const me = useMe()
  const db = useDb()
  const current = kind === 'diagnosis' ? c.diagnosisTechId : wo?.technicianId
  const techs = db.users.filter((u) => u.role === 'KTV' && u.active)
  const [tech, setTech] = useState(techs.find((t) => t.id !== current)?.id ?? '')
  const [reason, setReason] = useState('')
  const [tried, setTried] = useState(false)
  const m = useCaseAction(kind === 'diagnosis' ? api.assignDiagnosis : api.assignRepair, 'Đã phân công', onClose)
  const load = tech ? techLoad(db, tech) : undefined
  const needReason = !!current
  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title={kind === 'diagnosis' ? (current ? 'Đổi kỹ thuật viên chẩn đoán' : 'Giao kỹ thuật viên chẩn đoán') : current ? 'Đổi kỹ thuật viên sửa chữa' : `Phân công sửa ${wo?.code ?? ''}`}
      description='Chọn theo chuyên môn và khối lượng việc đang làm.'
      onSubmit={() => {
        setTried(true)
        if (!tech || (needReason && !reason.trim())) return
        m.mutate([me, c.id, c.version, tech, needReason ? reason : undefined])
      }}
      footer={
        <>
          <CancelButton onClick={onClose} />
          <SubmitButton type='submit' pending={m.isPending}>{load?.overloaded ? 'Vẫn giao' : 'Giao việc'}</SubmitButton>
        </>
      }
    >
      <RadioGroup value={tech} onValueChange={setTech} className='gap-2'>
        {techs.map((t) => {
          const l = techLoad(db, t.id)
          return (
            <label key={t.id} className={cn(radioCardClass, 'items-center')}>
              <RadioGroupItem value={t.id} disabled={t.id === current} />
              <span className='flex-1'>
                {t.name}
                {t.id === current && <span className='text-muted-foreground'> (đang phụ trách)</span>}
              </span>
              <span className={cn('tabular-nums', l.overloaded ? 'font-medium text-amber-700 dark:text-amber-400' : 'text-muted-foreground')}>
                {l.wo} WO · {l.diag} chẩn đoán
              </span>
            </label>
          )
        })}
      </RadioGroup>
      {load?.overloaded && (
        <Alert variant='warning'>
          <AlertTriangle />
          <AlertTitle>Kỹ thuật viên đang quá tải</AlertTitle>
          <AlertDescription className='tabular-nums'>Đang có {load.total} việc dở dang (ngưỡng {PARAMS.technicianOverload}). Cân nhắc giao người khác.</AlertDescription>
        </Alert>
      )}
      {needReason && (
        <Field label='Lý do đổi người' required error={tried && !reason.trim() && 'Đổi người phụ trách phải ghi lý do (BR-11).'}>
          {(id, desc, invalid) => <Input id={id} aria-describedby={desc} aria-invalid={invalid} value={reason} onChange={(e) => setReason(e.target.value)} placeholder='VD: Kỹ thuật viên nghỉ phép, cần người có chuyên môn máy in...' />}
        </Field>
      )}
    </FormDialog>
  )
}
