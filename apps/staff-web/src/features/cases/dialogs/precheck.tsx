// Bước 2 – Kiểm tra sơ bộ, yêu cầu và ghi nhận thông tin bổ sung.
import { useState } from 'react'
import { useDb, useMe } from '@/api/hooks'
import * as api from '@/api/service'
import { INFO_REQUEST_REASONS, WARRANTY_CHECK_LABEL } from '@/domain/model/catalog'
import { warrantyAuto } from '@/domain/rules/decision'
import type { WarrantyCheck } from '@/domain/model/types'
import { Textarea } from '@/components/ui/textarea'
import { CancelButton, Field, FormDialog, NativeSelect, SubmitButton } from '@/components/form-kit'
import { InfoList } from '@/components/woms'
import { type P, useCaseAction } from './shared'

export function Precheck({ c, onClose }: P) {
  const me = useMe()
  const db = useDb()
  const device = db.devices.find((d) => d.id === c.deviceId)!
  const [auto] = useState<WarrantyCheck>(() => warrantyAuto(device.purchaseDate, device.warrantyMonths))
  const [warranty, setWarranty] = useState<WarrantyCheck>(c.precheck?.warranty ?? auto)
  const updating = c.status === 'ELIGIBILITY_REVIEW'
  const [note, setNote] = useState(updating ? '' : (c.precheck?.note ?? ''))
  const [tried, setTried] = useState(false)
  const m = useCaseAction(api.savePrecheck, 'Đã lưu kết quả kiểm tra sơ bộ', onClose)
  const end = device.purchaseDate ? new Date(Date.parse(device.purchaseDate) + device.warrantyMonths * 30.44 * 86400_000) : undefined
  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title={updating ? 'Bổ sung kết quả kiểm tra sơ bộ' : 'Kiểm tra bảo hành sơ bộ'}
      description='Đối chiếu dữ liệu thời hạn và chính sách. Đây chưa phải kết luận bảo hành: kết luận chỉ đưa ra sau khi có chẩn đoán (C03).'
      onSubmit={() => {
        setTried(true)
        if (updating && !note.trim()) return
        m.mutate([me, c.id, c.version, { warranty, note }])
      }}
      footer={
        <>
          <CancelButton onClick={onClose} />
          <SubmitButton type='submit' pending={m.isPending}>Lưu kết quả</SubmitButton>
        </>
      }
    >
      <InfoList
        rows={[
          ['Serial', <span className='font-mono tabular-nums'>{device.serial}</span>],
          ['Ngày mua', <span className='tabular-nums'>{device.purchaseDate ? new Date(device.purchaseDate).toLocaleDateString('vi-VN') : 'Chưa có chứng từ'}</span>],
          ['Thời hạn', <span className='tabular-nums'>{`${device.warrantyMonths} tháng (${device.policyCode})`}</span>],
          ['Hết hạn', <span className='tabular-nums'>{end ? end.toLocaleDateString('vi-VN') : '—'}</span>],
        ]}
      />
      <Field label='Kết quả đối chiếu' hint={`Hệ thống gợi ý: ${WARRANTY_CHECK_LABEL[auto]}. Không tìm thấy serial thì chọn "Chưa đủ thông tin", không tự kết luận hết hạn (C05).`}>
        {(id, desc, invalid) => (
          <NativeSelect id={id} aria-describedby={desc} aria-invalid={invalid} value={warranty} onChange={(e) => setWarranty(e.target.value as WarrantyCheck)}>
            {Object.entries(WARRANTY_CHECK_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </NativeSelect>
        )}
      </Field>
      <Field label={updating ? 'Thông tin vừa bổ sung' : 'Ghi chú'} required={updating} error={tried && updating && !note.trim() && 'Ghi thông tin vừa bổ sung.'}>{(id, desc, invalid) => <Textarea id={id} aria-describedby={desc} aria-invalid={invalid} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
    </FormDialog>
  )
}

export function RequestInfo({ c, onClose }: P) {
  const me = useMe()
  const [reason, setReason] = useState(INFO_REQUEST_REASONS[0])
  const [detail, setDetail] = useState('')
  const m = useCaseAction(api.requestInfo, 'Đã chuyển phiếu sang chờ bổ sung', onClose)
  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title='Yêu cầu khách bổ sung'
      description='Phiếu chuyển sang "Chờ bổ sung thông tin". Liên hệ khách theo số điện thoại trên phiếu.'
      onSubmit={() => m.mutate([me, c.id, c.version, `${reason}${detail.trim() ? `. ${detail.trim()}` : ''}`])}
      footer={
        <>
          <CancelButton onClick={onClose} />
          <SubmitButton type='submit' pending={m.isPending}>Gửi yêu cầu</SubmitButton>
        </>
      }
    >
      <Field label='Thông tin cần bổ sung'>
        {(id, desc, invalid) => (
          <NativeSelect id={id} aria-describedby={desc} aria-invalid={invalid} value={reason} onChange={(e) => setReason(e.target.value)}>
            {INFO_REQUEST_REASONS.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </NativeSelect>
        )}
      </Field>
      <Field label='Chi tiết cho khách (không bắt buộc)'>{(id, desc, invalid) => <Textarea id={id} aria-describedby={desc} aria-invalid={invalid} rows={2} value={detail} onChange={(e) => setDetail(e.target.value)} />}</Field>
    </FormDialog>
  )
}

export function InfoSupplied({ c, onClose }: P) {
  const me = useMe()
  const [note, setNote] = useState('')
  const [tried, setTried] = useState(false)
  const m = useCaseAction(api.infoSupplied, 'Đã ghi nhận thông tin bổ sung', onClose)
  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title='Khách đã bổ sung thông tin'
      description={`Yêu cầu trước đó: ${c.infoRequest ?? '—'}`}
      onSubmit={() => {
        setTried(true)
        if (note.trim()) m.mutate([me, c.id, c.version, note])
      }}
      footer={
        <>
          <CancelButton onClick={onClose} />
          <SubmitButton type='submit' pending={m.isPending}>Xác nhận</SubmitButton>
        </>
      }
    >
      <Field label='Khách đã cung cấp gì' required error={tried && !note.trim() && 'Ghi rõ thông tin đã nhận.'}>
        {(id, desc, invalid) => <Textarea id={id} aria-describedby={desc} aria-invalid={invalid} rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder='VD: Đã nhận ảnh hóa đơn ngày 02/03/2026, khớp serial.' />}
      </Field>
    </FormDialog>
  )
}
