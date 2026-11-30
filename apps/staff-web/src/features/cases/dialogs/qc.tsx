// Bước 7 – Kiểm tra chất lượng.
import { useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { useDb, useMe } from '@/api/hooks'
import * as api from '@/api/service'
import { currentPlan } from '@/domain/rules/plan-change'
import { PARAMS } from '@/domain/model/params'
import { QC_CHECKLIST } from '@/domain/model/catalog'
import type { Photo, QcItem } from '@/domain/model/types'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { CancelButton, Field, FormSheet, SubmitButton } from '@/components/form-kit'
import { Pill } from '@/components/woms'
import { PhotoPicker } from '../components/photo-picker'
import { type P, useCaseAction } from './shared'

export function Qc({ c, onClose }: P) {
  const me = useMe()
  const db = useDb()
  const device = db.devices.find((d) => d.id === c.deviceId)!
  const [items, setItems] = useState<QcItem[]>(QC_CHECKLIST[device.kind].map((i) => ({ ...i, pass: false, note: '' })))
  const [defect, setDefect] = useState('')
  const [photos, setPhotos] = useState<Photo[]>([])
  const [tried, setTried] = useState(false)
  const m = useCaseAction(api.submitQc, 'Đã lưu kết quả kiểm tra', onClose)
  const pass = items.every((i) => !i.mandatory || i.pass)
  const mandatoryTotal = items.filter((i) => i.mandatory).length
  const mandatoryPassed = items.filter((i) => i.mandatory && i.pass).length
  const last = c.reworkCount >= PARAMS.maxRework
  return (
    <FormSheet
      open
      onOpenChange={onClose}
      title={`Kiểm tra chất lượng lần ${c.qc.length + 1}`}
      description='Đạt khi mọi tiêu chí bắt buộc đều đạt (BR-20). Không đạt thì ghi lỗi còn tồn tại và chuyển sửa lại.'
      onSubmit={() => {
        setTried(true)
        if (!pass && !defect.trim()) return
        m.mutate([me, c.id, c.version, items, defect, photos])
      }}
      footer={
        <>
          <CancelButton onClick={onClose} />
          <SubmitButton type='submit' pending={m.isPending} variant={pass ? 'default' : 'destructive'}>
            {pass ? 'Xác nhận đạt' : last ? 'Không đạt, chuyển quản lý' : 'Không đạt, chuyển sửa lại'}
          </SubmitButton>
        </>
      }
    >
      <p className='bg-muted rounded-md p-3 text-sm'>
        <span className='font-medium'>Lỗi ban đầu:</span> {c.symptom}
        <br />
        <span className='font-medium'>Đã làm:</span> {currentPlan(c)}
        {c.reworkCount > 0 && (
          <>
            <br />
            <span className='font-medium'>Đã sửa lại:</span> <span className='tabular-nums'>{c.reworkCount}/{PARAMS.maxRework}</span> lần
          </>
        )}
      </p>
      <div className='grid gap-2'>
        <p className='text-muted-foreground text-xs font-medium tabular-nums'>
          Bắt buộc đạt {mandatoryPassed}/{mandatoryTotal}
        </p>
        <ul className='grid gap-2'>
          {items.map((it, i) => (
            <li key={it.label} className='grid gap-2 rounded-md border p-3'>
              <label className='flex cursor-pointer items-center gap-2 text-sm'>
                <Checkbox checked={it.pass} onCheckedChange={(v) => setItems(items.map((x, j) => (j === i ? { ...x, pass: v === true } : x)))} />
                <span className='flex-1'>{it.label}</span>
                {it.mandatory ? <Pill tone='neutral'>Bắt buộc</Pill> : <span className='text-muted-foreground text-xs'>Không bắt buộc</span>}
              </label>
              {!it.pass && (
                <Input
                  aria-label={`Ghi chú: ${it.label}`}
                  placeholder='Ghi chú nếu không đạt'
                  className='bg-muted/30 h-8 text-xs'
                  value={it.note}
                  onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, note: e.target.value } : x)))}
                />
              )}
            </li>
          ))}
        </ul>
      </div>
      {!pass && (
        <Field label='Lỗi còn tồn tại' required error={tried && !defect.trim() && 'Mô tả lỗi để kỹ thuật viên xử lý lại.'}>
          {(id, desc, invalid) => <Textarea id={id} aria-describedby={desc} aria-invalid={invalid} rows={2} value={defect} onChange={(e) => setDefect(e.target.value)} />}
        </Field>
      )}
      <PhotoPicker label='Ảnh kết quả kiểm tra' required={false} max={4} hint='Không bắt buộc. Chụp khi cần chứng minh tình trạng sau kiểm tra, tối đa 4 ảnh.' value={photos} onChange={setPhotos} />
      {!pass && last && (
        <Alert variant='warning'>
          <AlertTriangle />
          <AlertDescription className='tabular-nums'>Đã sửa lại {c.reworkCount} lần. Lần này không đạt sẽ chuyển quản lý quyết định, không tự động đổi máy (BR-22, C13).</AlertDescription>
        </Alert>
      )}
    </FormSheet>
  )
}
