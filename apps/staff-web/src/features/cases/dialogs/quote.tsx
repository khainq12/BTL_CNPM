// Bước 5 – Gửi báo giá đã duyệt, ghi nhận phản hồi của khách.
import { useState } from 'react'
import { cn } from '@/lib/utils'
import { useMe } from '@/api/hooks'
import * as api from '@/api/service'
import { fmtMoney } from '@/domain/model/format'
import { CONFIRM_METHODS } from '@/domain/model/catalog'
import { Input } from '@/components/ui/input'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { CancelButton, Field, FormDialog, NativeSelect, radioCardClass, SubmitButton } from '@/components/form-kit'
import { QuoteLines } from '../components/quote-table'
import { type P, useCaseAction } from './shared'

export function SendQuote({ c, onClose }: P) {
  const me = useMe()
  const q = c.quotes.at(-1)!
  const m = useCaseAction(api.sendApprovedQuote, 'Đã gửi báo giá cho khách', onClose)
  return (
    <FormDialog
      open
      onOpenChange={onClose}
      wide
      title={`Gửi báo giá v${q.version} cho khách`}
      description='Báo giá đã được quản lý duyệt. Khách xác nhận qua Customer Portal hoặc tại quầy.'
      onSubmit={() => m.mutate([me, c.id, c.version])}
      footer={
        <>
          <CancelButton onClick={onClose} />
          <SubmitButton type='submit' pending={m.isPending}>Gửi báo giá</SubmitButton>
        </>
      }
    >
      <QuoteLines items={q.items} labor={q.labor} total={q.total} />
    </FormDialog>
  )
}

export function QuoteResponse({ c, onClose }: P) {
  const me = useMe()
  const q = c.quotes.at(-1)!
  const [accepted, setAccepted] = useState<'yes' | 'no'>('yes')
  const [method, setMethod] = useState('')
  const [note, setNote] = useState('')
  const [tried, setTried] = useState(false)
  const m = useCaseAction(api.recordQuoteResponse, 'Đã ghi nhận phản hồi của khách', onClose)
  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title={`Phản hồi báo giá v${q.version} · ${fmtMoney(q.total)}`}
      description='Chỉ bắt đầu sửa có phí khi khách đồng ý báo giá hiện hành (BR-08). Xác nhận phải truy vết được (C08).'
      onSubmit={() => {
        setTried(true)
        if (method) m.mutate([me, c.id, c.version, { accepted: accepted === 'yes', method, note }])
      }}
      footer={
        <>
          <CancelButton onClick={onClose} />
          <SubmitButton type='submit' pending={m.isPending}>Lưu phản hồi</SubmitButton>
        </>
      }
    >
      <RadioGroup value={accepted} onValueChange={(v) => setAccepted(v as 'yes' | 'no')} className='grid-cols-2'>
        <label className={cn(radioCardClass, 'items-center gap-2')}>
          <RadioGroupItem value='yes' /> Khách đồng ý sửa
        </label>
        <label className={cn(radioCardClass, 'items-center gap-2')}>
          <RadioGroupItem value='no' /> Khách từ chối
        </label>
      </RadioGroup>
      <Field label='Phương thức xác nhận' required error={tried && !method && 'Chọn phương thức khách xác nhận.'}>
        {(id, desc, invalid) => (
          <NativeSelect id={id} aria-describedby={desc} aria-invalid={invalid} value={method} onChange={(e) => setMethod(e.target.value)}>
            <option value=''>Chọn phương thức</option>
            {CONFIRM_METHODS.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </NativeSelect>
        )}
      </Field>
      <Field label='Ghi chú'>{(id, desc, invalid) => <Input id={id} aria-describedby={desc} aria-invalid={invalid} value={note} onChange={(e) => setNote(e.target.value)} placeholder='Mã OTP, số phiếu ký, thời điểm gọi...' />}</Field>
      {accepted === 'no' && <p className='text-muted-foreground text-sm'>Phiếu chuyển sang "Chuẩn bị trả không sửa". Có thể thu phí kiểm tra nếu khách đã đồng ý trước (PARAM-07).</p>}
    </FormDialog>
  )
}
