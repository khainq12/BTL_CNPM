// Bước 4 – Biên bản chẩn đoán.
import { useState } from 'react'
import { useMe } from '@/api/hooks'
import * as api from '@/api/service'
import { CAUSE_LABEL } from '@/domain/model/catalog'
import type { CauseType } from '@/domain/model/types'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { CancelButton, Field, FormSheet, NativeSelect, SubmitButton } from '@/components/form-kit'
import { PartRows, TaskRows } from '../components/editors'
import { type P, useCaseAction } from './shared'

export function Diagnosis({ c, onClose }: P) {
  const me = useMe()
  const old = c.status === 'ELIGIBILITY_REVIEW' ? c.diagnosis : undefined
  const [cause, setCause] = useState(old?.cause ?? '')
  const [causeType, setCauseType] = useState<CauseType>('PHAN_CUNG')
  const [severity, setSeverity] = useState<'NHE' | 'TRUNG_BINH' | 'NANG'>('NHE')
  const [repairable, setRepairable] = useState(true)
  const [plan, setPlan] = useState(old?.plan ?? '')
  const [tasks, setTasks] = useState(old?.tasks.length ? old.tasks : [{ title: '', minutes: 30 }])
  const [parts, setParts] = useState<{ partId: string; qty: number }[]>(old?.parts ?? [])
  const [labor, setLabor] = useState(old?.laborEstimate ?? 0)
  const [tried, setTried] = useState(false)
  const m = useCaseAction(api.submitDiagnosis, 'Đã nộp biên bản chẩn đoán', onClose)
  const validTasks = tasks.filter((t) => t.title.trim())
  const errs = {
    cause: !cause.trim() && 'Nhập nguyên nhân lỗi.',
    plan: repairable && !plan.trim() && 'Nhập phương án sửa.',
    tasks: repairable && validTasks.length === 0 && 'Thêm ít nhất 1 công việc.',
  }
  return (
    <FormSheet
      open
      onOpenChange={onClose}
      title={old ? 'Cập nhật biên bản chẩn đoán' : 'Biên bản chẩn đoán'}
      description={`${c.code}. Ghi nguyên nhân, khả năng sửa, phương án và linh kiện dự kiến. CSKH dựa vào biên bản này để kết luận bảo hành.`}
      onSubmit={() => {
        setTried(true)
        if (Object.values(errs).some(Boolean)) return
        m.mutate([me, c.id, c.version, { cause, causeType, severity, repairable, plan, tasks: repairable ? validTasks : [], parts: repairable ? parts.filter((p) => p.partId) : [], laborEstimate: labor }])
      }}
      footer={
        <>
          <CancelButton onClick={onClose} />
          <SubmitButton type='submit' pending={m.isPending}>Nộp biên bản</SubmitButton>
        </>
      }
    >
      <p className='bg-muted rounded-md p-3 text-sm'>
        <span className='font-medium'>Khách báo:</span> {c.symptom}
      </p>
      <div className='grid gap-4 sm:grid-cols-2'>
        <Field label='Phân loại nguyên nhân'>
          {(id, desc, invalid) => (
            <NativeSelect id={id} aria-describedby={desc} aria-invalid={invalid} value={causeType} onChange={(e) => setCauseType(e.target.value as CauseType)}>
              {Object.entries(CAUSE_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
        <Field label='Mức độ'>
          {(id, desc, invalid) => (
            <NativeSelect id={id} aria-describedby={desc} aria-invalid={invalid} value={severity} onChange={(e) => setSeverity(e.target.value as typeof severity)}>
              <option value='NHE'>Nhẹ</option>
              <option value='TRUNG_BINH'>Trung bình</option>
              <option value='NANG'>Nặng</option>
            </NativeSelect>
          )}
        </Field>
      </div>
      <Field label='Nguyên nhân lỗi' required error={tried && errs.cause} hint='Ghi bằng chứng nếu lỗi do rơi vỡ, vào nước, tự tháo lắp (AT-03).'>
        {(id, desc, invalid) => <Textarea id={id} aria-describedby={desc} aria-invalid={invalid} rows={3} value={cause} onChange={(e) => setCause(e.target.value)} />}
      </Field>
      <label className='flex items-center gap-2 text-sm font-medium'>
        <Checkbox checked={!repairable} onCheckedChange={(v) => setRepairable(v !== true)} />
        Không thể sửa tại trung tâm (D10)
      </label>
      {repairable && (
        <>
          <Field label='Phương án sửa' required error={tried && errs.plan}>
            {(id, desc, invalid) => <Textarea id={id} aria-describedby={desc} aria-invalid={invalid} rows={2} value={plan} onChange={(e) => setPlan(e.target.value)} />}
          </Field>
          <TaskRows label='Công việc dự kiến' value={tasks} onChange={setTasks} error={tried && errs.tasks} />
          <PartRows label='Linh kiện dự kiến' value={parts} onChange={setParts} />
          <Field label='Tiền công ước tính (nếu sửa có phí)' hint='Để 0 nếu dự kiến bảo hành miễn phí.'>
            {(id, desc, invalid) => <Input id={id} aria-describedby={desc} aria-invalid={invalid} type='number' min={0} step={10000} value={labor} onChange={(e) => setLabor(Number(e.target.value))} className='w-48 tabular-nums' />}
          </Field>
        </>
      )}
    </FormSheet>
  )
}
