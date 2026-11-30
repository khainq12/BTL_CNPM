// Bước 8 – Kết luận trả không sửa và bàn giao.
import { useState } from 'react'
import { cn } from '@/lib/utils'
import { useDb, useMe } from '@/api/hooks'
import * as api from '@/api/service'
import { fmtMoney } from '@/domain/model/format'
import { PARAMS } from '@/domain/model/params'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Textarea } from '@/components/ui/textarea'
import { CancelButton, Field, FormDialog, FormSheet, NativeSelect, radioCardClass, SubmitButton } from '@/components/form-kit'
import { type P, useCaseAction } from './shared'

export function ReturnConfirm({ c, onClose }: P) {
  const me = useMe()
  const [text, setText] = useState(c.eligibility?.decision === 'KHONG_SUA' ? c.eligibility.reason : '')
  const [fee, setFee] = useState(false)
  const [tried, setTried] = useState(false)
  const m = useCaseAction(api.confirmReturn, 'Thiết bị đã sẵn sàng trả khách', onClose)
  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title='Kết luận trả thiết bị không sửa'
      description='Bàn giao không sửa không cần QC đạt, nhưng phải có kết luận rõ ràng (C14, BR-23).'
      onSubmit={() => {
        setTried(true)
        if (text.trim()) m.mutate([me, c.id, c.version, { text, feeAgreed: fee }])
      }}
      footer={
        <>
          <CancelButton onClick={onClose} />
          <SubmitButton type='submit' pending={m.isPending}>Chuyển chờ bàn giao</SubmitButton>
        </>
      }
    >
      <Field label='Kết luận gửi khách' required error={tried && !text.trim() && 'Ghi kết luận.'}>
        {(id, desc, invalid) => <Textarea id={id} aria-describedby={desc} aria-invalid={invalid} rows={3} value={text} onChange={(e) => setText(e.target.value)} />}
      </Field>
      <label className='flex items-center gap-2 text-sm'>
        <Checkbox checked={fee} onCheckedChange={(v) => setFee(v === true)} />
        Khách đã được báo trước và đồng ý phí kiểm tra {fmtMoney(PARAMS.inspectionFee)}
      </label>
    </FormDialog>
  )
}

export function Handover({ c, onClose }: P) {
  const me = useMe()
  const db = useDb()
  const cu = db.customers.find((x) => x.id === c.customerId)!
  const [relation, setRelation] = useState<'CHINH_CHU' | 'NHAN_HO'>('CHINH_CHU')
  const [name, setName] = useState(cu.name)
  const [phone, setPhone] = useState(cu.phone)
  const [idNote, setIdNote] = useState('')
  const [accOk, setAccOk] = useState(false)
  const [condOk, setCondOk] = useState(false)
  const [signed, setSigned] = useState(false)
  const [rating, setRating] = useState<number | undefined>()
  const [feedback, setFeedback] = useState('')
  const [tried, setTried] = useState(false)
  const m = useCaseAction(api.handover, 'Đã bàn giao, phiếu hoàn tất', onClose)
  const fee = c.returnConclusion?.feeAgreed ? PARAMS.inspectionFee : 0
  const errs = { name: !name.trim() && 'Nhập tên người nhận.', id: !idNote.trim() && 'Ghi cách xác thực người nhận.', checks: !(accOk && condOk && signed) && 'Đối chiếu đủ 3 mục trước khi bàn giao (BR-24).' }
  return (
    <FormSheet
      open
      onOpenChange={onClose}
      title={c.returnConclusion ? 'Bàn giao thiết bị không sửa' : 'Bàn giao thiết bị'}
      description='Đối chiếu đúng người nhận, thiết bị và phụ kiện với lúc tiếp nhận, có xác nhận rồi mới hoàn tất (AT-12).'
      onSubmit={() => {
        setTried(true)
        if (Object.values(errs).some(Boolean)) return
        m.mutate([me, c.id, c.version, { recipientName: name, recipientPhone: phone, relation, idNote, accessoriesOk: accOk, conditionOk: condOk, signed, inspectionFee: fee, rating, feedback }])
      }}
      footer={
        <>
          <CancelButton onClick={onClose} />
          <SubmitButton type='submit' pending={m.isPending}>Xác nhận bàn giao</SubmitButton>
        </>
      }
    >
      <RadioGroup value={relation} onValueChange={(v) => setRelation(v as typeof relation)} className='grid-cols-2'>
        <label className={cn(radioCardClass, 'items-center gap-2')}>
          <RadioGroupItem value='CHINH_CHU' /> Chính chủ
        </label>
        <label className={cn(radioCardClass, 'items-center gap-2')}>
          <RadioGroupItem value='NHAN_HO' /> Người nhận hộ
        </label>
      </RadioGroup>
      <div className='grid gap-4 sm:grid-cols-2'>
        <Field label='Họ tên người nhận' required error={tried && errs.name}>
          {(id, desc, invalid) => <Input id={id} aria-describedby={desc} aria-invalid={invalid} value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <Field label='Số điện thoại'>{(id, desc, invalid) => <Input id={id} aria-describedby={desc} aria-invalid={invalid} className='tabular-nums' value={phone} onChange={(e) => setPhone(e.target.value)} />}</Field>
      </div>
      <Field label='Xác thực người nhận' required error={tried && errs.id} hint={relation === 'NHAN_HO' ? 'Nhận hộ: ghi giấy ủy quyền hoặc xác nhận qua điện thoại chủ máy.' : 'Ví dụ: đối chiếu biên nhận gốc, CCCD.'}>
        {(id, desc, invalid) => <Input id={id} aria-describedby={desc} aria-invalid={invalid} value={idNote} onChange={(e) => setIdNote(e.target.value)} />}
      </Field>
      <fieldset className='grid gap-2'>
        <legend className={cn('mb-1 text-sm font-medium', tried && errs.checks && 'text-destructive')}>Đối chiếu với lúc tiếp nhận</legend>
        <div className={cn('grid gap-2 rounded-md border p-3', tried && errs.checks && 'border-destructive')}>
          <p className='text-muted-foreground text-sm'>
            Phụ kiện lúc nhận: {c.noAccessories ? 'Không có phụ kiện' : c.accessories.join(', ')}. Tình trạng: {c.condition || '—'}
          </p>
          <label className='flex items-center gap-2 text-sm'>
            <Checkbox checked={accOk} onCheckedChange={(v) => setAccOk(v === true)} /> Đã trả đủ phụ kiện
          </label>
          <label className='flex items-center gap-2 text-sm'>
            <Checkbox checked={condOk} onCheckedChange={(v) => setCondOk(v === true)} /> Khách đã kiểm tra thiết bị cùng nhân viên
          </label>
          <label className='flex items-center gap-2 text-sm'>
            <Checkbox checked={signed} onCheckedChange={(v) => setSigned(v === true)} /> Người nhận đã ký biên bản bàn giao
          </label>
          {tried && errs.checks && <p className='text-destructive text-xs'>{errs.checks}</p>}
        </div>
      </fieldset>
      {fee > 0 && (
        <p className='bg-accent/50 border-primary/30 flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm tabular-nums'>
          <span>Thu phí kiểm tra:</span> <span className='text-base font-semibold'>{fmtMoney(fee)}</span>
        </p>
      )}
      {c.quotes.at(-1)?.status === 'KHACH_DONG_Y' && (
        <p className='bg-accent/50 border-primary/30 flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm tabular-nums'>
          <span>Thu tiền sửa theo báo giá:</span> <span className='text-base font-semibold'>{fmtMoney(c.quotes.at(-1)!.total)}</span>
        </p>
      )}
      <Field label='Khách đánh giá (không bắt buộc)'>
        {(id, desc, invalid) => (
          <NativeSelect id={id} aria-describedby={desc} aria-invalid={invalid} value={rating ?? ''} onChange={(e) => setRating(e.target.value ? Number(e.target.value) : undefined)} className='w-48'>
            <option value=''>Khách chưa đánh giá</option>
            {[5, 4, 3, 2, 1].map((n) => (
              <option key={n} value={n}>
                {n} sao
              </option>
            ))}
          </NativeSelect>
        )}
      </Field>
      <Field label='Góp ý của khách'>{(id, desc, invalid) => <Textarea id={id} aria-describedby={desc} aria-invalid={invalid} rows={2} value={feedback} onChange={(e) => setFeedback(e.target.value)} />}</Field>
    </FormSheet>
  )
}
