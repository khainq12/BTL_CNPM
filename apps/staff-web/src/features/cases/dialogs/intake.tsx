// Bước 1 – Nhận máy của yêu cầu trực tuyến, chọn phụ kiện, đề nghị hủy phiếu.
import { useState } from 'react'
import { useMe } from '@/api/hooks'
import * as api from '@/api/service'
import { ACCESSORIES } from '@/domain/model/catalog'
import type { Photo } from '@/domain/model/types'
import { Checkbox } from '@/components/ui/checkbox'
import { Textarea } from '@/components/ui/textarea'
import { CancelButton, Field, FormDialog, SubmitButton } from '@/components/form-kit'
import { PhotoPicker } from '../components/photo-picker'
import { type P, useCaseAction } from './shared'

export function AcceptOnline({ c, onClose }: P) {
  const me = useMe()
  const [condition, setCondition] = useState('')
  const [acc, setAcc] = useState<string[]>([])
  const [none, setNone] = useState(false)
  const [photos, setPhotos] = useState<Photo[]>([])
  const [tried, setTried] = useState(false)
  const m = useCaseAction(api.acceptOnline, 'Đã nhận máy và lập biên nhận', onClose)
  const errs = { condition: !condition.trim() && 'Mô tả tình trạng bên ngoài.', acc: !none && acc.length === 0 && 'Chọn phụ kiện hoặc "Không có phụ kiện".', photos: photos.length === 0 && 'Chụp ít nhất 1 ảnh hiện trạng.' }
  return (
    <FormDialog
      open
      onOpenChange={onClose}
      wide
      title='Nhận máy cho yêu cầu trực tuyến'
      description='Đối chiếu thiết bị khách mang tới với yêu cầu đã gửi, ghi hiện trạng để đối chiếu khi bàn giao.'
      onSubmit={() => {
        setTried(true)
        if (Object.values(errs).some(Boolean)) return
        m.mutate([me, c.id, c.version, { condition, accessories: acc, noAccessories: none, photos }])
      }}
      footer={
        <>
          <CancelButton onClick={onClose} />
          <SubmitButton type='submit' pending={m.isPending}>Nhận máy</SubmitButton>
        </>
      }
    >
      <Field label='Tình trạng bên ngoài' required error={tried && errs.condition}>
        {(id, desc, invalid) => <Textarea id={id} aria-describedby={desc} aria-invalid={invalid} rows={2} value={condition} onChange={(e) => setCondition(e.target.value)} placeholder='VD: Trầy góc trái nắp máy, đủ phím.' />}
      </Field>
      <AccessoryPicker value={acc} onChange={setAcc} none={none} onNone={setNone} error={tried && errs.acc} />
      <PhotoPicker value={photos} onChange={setPhotos} error={tried && errs.photos} />
    </FormDialog>
  )
}

export function AccessoryPicker({ value, onChange, none, onNone, error }: { value: string[]; onChange: (v: string[]) => void; none: boolean; onNone: (v: boolean) => void; error?: string | false }) {
  return (
    <fieldset className='grid gap-2'>
      <legend className={`mb-1 text-sm font-medium ${error ? 'text-destructive' : ''}`}>
        Phụ kiện đi kèm<span className='text-destructive'>*</span>
      </legend>
      <div className='flex flex-wrap gap-x-5 gap-y-2'>
        {ACCESSORIES.map((a) => (
          <label key={a} className='flex items-center gap-2 text-sm'>
            <Checkbox disabled={none} checked={value.includes(a)} onCheckedChange={(on) => onChange(on ? [...value, a] : value.filter((x) => x !== a))} />
            {a}
          </label>
        ))}
      </div>
      <label className='flex items-center gap-2 text-sm font-medium'>
        <Checkbox
          checked={none}
          onCheckedChange={(on) => {
            onNone(on === true)
            if (on) onChange([])
          }}
        />
        Không có phụ kiện
      </label>
      {error && <p className='text-destructive text-xs'>{error}</p>}
    </fieldset>
  )
}

export function CancelRequest({ c, onClose }: P) {
  const me = useMe()
  const [reason, setReason] = useState('')
  const [tried, setTried] = useState(false)
  const m = useCaseAction(api.requestCancel, 'Đã gửi đề nghị hủy cho quản lý', onClose)
  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title={`Đề nghị hủy phiếu ${c.code}`}
      description='Chỉ hủy được phiếu chưa xử lý. Quản lý sẽ duyệt trước khi phiếu chuyển sang Đã hủy (BR-30).'
      onSubmit={() => {
        setTried(true)
        if (reason.trim()) m.mutate([me, c.id, c.version, reason])
      }}
      footer={
        <>
          <CancelButton onClick={onClose} />
          <SubmitButton type='submit' variant='destructive' pending={m.isPending}>Gửi đề nghị hủy</SubmitButton>
        </>
      }
    >
      <Field label='Lý do hủy' required error={tried && !reason.trim() && 'Ghi lý do hủy.'}>
        {(id, desc, invalid) => <Textarea id={id} aria-describedby={desc} aria-invalid={invalid} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder='VD: Khách đổi ý, mang máy về...' />}
      </Field>
    </FormDialog>
  )
}
