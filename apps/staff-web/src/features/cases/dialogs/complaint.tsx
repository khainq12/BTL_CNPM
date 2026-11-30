// Ghi nhận khiếu nại.
import { useState } from 'react'
import { useMe } from '@/api/hooks'
import * as api from '@/api/service'
import { Textarea } from '@/components/ui/textarea'
import { CancelButton, Field, FormDialog, SubmitButton } from '@/components/form-kit'
import { type P, useCaseAction } from './shared'

export function Complaint({ c, onClose }: P) {
  const me = useMe()
  const [content, setContent] = useState('')
  const [tried, setTried] = useState(false)
  const m = useCaseAction((cid: string, text: string) => api.createComplaint(me, cid, text), 'Đã ghi nhận khiếu nại', onClose)
  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title={`Khiếu nại cho phiếu ${c.code}`}
      onSubmit={() => {
        setTried(true)
        if (content.trim()) m.mutate([c.id, content])
      }}
      footer={
        <>
          <CancelButton onClick={onClose} />
          <SubmitButton type='submit' pending={m.isPending}>Ghi nhận</SubmitButton>
        </>
      }
    >
      <Field label='Nội dung khiếu nại' required error={tried && !content.trim() && 'Nhập nội dung.'}>
        {(id, desc, invalid) => <Textarea id={id} aria-describedby={desc} aria-invalid={invalid} rows={4} value={content} onChange={(e) => setContent(e.target.value)} />}
      </Field>
    </FormDialog>
  )
}
