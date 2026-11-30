// Bước 5 – Kết luận điều kiện bảo hành.
import { useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useDb, useMe } from '@/api/hooks'
import * as api from '@/api/service'
import { PARAMS } from '@/domain/model/params'
import { CAUSE_LABEL, DECISION_LABEL, WARRANTY_CHECK_LABEL } from '@/domain/model/catalog'
import { allowedDecisions, applicableRules, DECISION_RULES, ruleFacts } from '@/domain/rules/decision'
import type { EligibilityDecision } from '@/domain/model/types'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Textarea } from '@/components/ui/textarea'
import { CancelButton, Field, FormSheet, NativeSelect, radioCardClass, SubmitButton } from '@/components/form-kit'
import { QuoteBuilder, quoteTotal, untouchedRowsRemoved } from '../components/editors'
import { type P, useCaseAction } from './shared'

export function Eligibility({ c, onClose }: P) {
  const me = useMe()
  const db = useDb()
  const d = c.diagnosis!
  const rules = applicableRules(ruleFacts(db.cases, c))
  const suggested = rules[0]
  const exceptionDone = c.eligibility?.exceptionApproved
  const [rule, setRule] = useState(suggested)
  const allowed = allowedDecisions(d.repairable, exceptionDone, rule)
  const defaultDecision = (code: string): EligibilityDecision => {
    const ok = allowedDecisions(d.repairable, exceptionDone, code)
    const dd = exceptionDone === true ? 'MIEN_PHI' : DECISION_RULES.find((r) => r.code === code)?.decision
    return dd && ok.includes(dd) ? dd : ok[0]
  }
  // Kết luận mặc định luôn nằm trong các lựa chọn được phép (ví dụ sau khi quản lý từ chối ngoại lệ).
  const [decision, setDecision] = useState<EligibilityDecision>(() => defaultDecision(suggested))
  const notEnough = exceptionDone === undefined && (suggested === 'D6' || suggested === 'D7')
  const [reason, setReason] = useState('')
  const [items, setItems] = useState(() =>
    d.parts.map((p) => {
      const part = db.parts.find((x) => x.id === p.partId)!
      return { label: part.name, qty: p.qty, unitPrice: part.price }
    })
  )
  const [labor, setLabor] = useState(d.laborEstimate)
  const [tried, setTried] = useState(false)
  const m = useCaseAction(api.decideEligibility, 'Đã lưu kết luận bảo hành', onClose)
  const total = quoteTotal(items, labor)
  const quoteRejected = c.quotes.at(-1)?.status === 'TU_CHOI_DUYET'
  const hasWarnNotice = !d.repairable || exceptionDone === false || quoteRejected || notEnough
  return (
    <FormSheet
      open
      onOpenChange={onClose}
      title='Kết luận điều kiện bảo hành'
      description='CSKH là người kết luận (C01), dựa trên kiểm tra sơ bộ, biên bản chẩn đoán và bảng quyết định D1–D10.'
      onSubmit={() => {
        setTried(true)
        if (!reason.trim()) return
        m.mutate([me, c.id, c.version, { decision, ruleCode: rule, reason, quote: decision === 'CO_PHI' ? { items: untouchedRowsRemoved(items), labor } : undefined }])
      }}
      footer={
        <>
          <CancelButton onClick={onClose} />
          <SubmitButton type='submit' pending={m.isPending}>
            {decision === 'CO_PHI' && total > PARAMS.quoteApprovalThreshold ? 'Gửi quản lý duyệt báo giá' : decision === 'CO_PHI' ? 'Lưu và gửi báo giá' : decision === 'NGOAI_LE' ? 'Gửi quản lý duyệt' : 'Lưu kết luận'}
          </SubmitButton>
        </>
      }
    >
      <div className='bg-muted grid gap-1 rounded-md p-3 text-sm'>
        <p>
          <span className='font-medium'>Kiểm tra sơ bộ:</span> {c.precheck ? WARRANTY_CHECK_LABEL[c.precheck.warranty] : 'chưa có'}
        </p>
        <p>
          <span className='font-medium'>Chẩn đoán:</span> {CAUSE_LABEL[d.causeType]}. {d.cause}
        </p>
        {exceptionDone === true && <p className='font-medium'>Quản lý đã duyệt đề nghị ngoại lệ.</p>}
      </div>
      {hasWarnNotice && (
        <Alert variant='warning'>
          <AlertTriangle />
          <AlertDescription>
            {!d.repairable && <p>Kỹ thuật viên kết luận không sửa được tại trung tâm.</p>}
            {exceptionDone === false && <p>Quản lý đã từ chối đề nghị ngoại lệ.</p>}
            {quoteRejected && <p>Báo giá trước bị quản lý từ chối. Lập báo giá mới hoặc chọn hướng khác.</p>}
            {notEnough && suggested === 'D6' && <p>Chưa đủ thông tin để kết luận. Đóng cửa sổ này và bấm "Bổ sung kết quả sơ bộ" khi đã có thông tin.</p>}
            {notEnough && suggested === 'D7' && <p>Chưa xác định nguyên nhân lỗi. Kỹ thuật viên cần kiểm tra tiếp và cập nhật biên bản trước khi kết luận.</p>}
          </AlertDescription>
        </Alert>
      )}
      <Field
        label='Quy tắc áp dụng'
        hint={rules.length > 1 ? `Gợi ý theo dữ liệu: ${suggested}. Có thể chọn quy tắc khác trong danh sách nếu có căn cứ.` : 'Xác định theo kết quả kiểm tra sơ bộ và chẩn đoán.'}
      >
        {(id, desc, invalid) => (
          <NativeSelect
            id={id}
            aria-describedby={desc}
            aria-invalid={invalid}
            value={rule}
            onChange={(e) => {
              setRule(e.target.value)
              setDecision(defaultDecision(e.target.value))
            }}
          >
            {DECISION_RULES.filter((r) => rules.includes(r.code)).map((r) => (
              <option key={r.code} value={r.code}>
                {r.code} · {r.when}
              </option>
            ))}
          </NativeSelect>
        )}
      </Field>
      <fieldset className='grid gap-2'>
        <legend className='mb-1 text-sm font-medium'>Kết luận</legend>
        <RadioGroup value={decision} onValueChange={(v) => setDecision(v as EligibilityDecision)} className='gap-2 sm:grid-cols-2'>
          {(Object.keys(DECISION_LABEL) as EligibilityDecision[]).map((k) => (
            <label key={k} className={cn(radioCardClass, 'items-center gap-2')}>
              <RadioGroupItem value={k} disabled={!allowed.includes(k)} />
              {DECISION_LABEL[k]}
            </label>
          ))}
        </RadioGroup>
      </fieldset>
      <Field label='Lý do, căn cứ' required error={tried && !reason.trim() && 'Ghi lý do kết luận (BR-05).'}>
        {(id, desc, invalid) => <Textarea id={id} aria-describedby={desc} aria-invalid={invalid} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />}
      </Field>
      {decision === 'CO_PHI' && <QuoteBuilder title={`Báo giá v${c.quotes.length + 1}`} items={items} onItems={setItems} labor={labor} onLabor={setLabor} />}
    </FormSheet>
  )
}
