// Chọn hộp thoại theo thao tác.
import type { ActionKey } from '../logic'
import { PlanChangeDialog } from './plan-change'
import type { P } from './shared'
import { AcceptOnline, CancelRequest } from './intake'
import { InfoSupplied, Precheck, RequestInfo } from './precheck'
import { Assign } from './assign'
import { Diagnosis } from './diagnosis'
import { Eligibility } from './eligibility'
import { QuoteResponse, SendQuote } from './quote'
import { Handover, ReturnConfirm } from './handover'
import { FinishRepair, StartRepair } from './repair'
import { Qc } from './qc'
import { Complaint } from './complaint'

export function ActionDialog({ action, ...p }: P & { action: ActionKey }) {
  switch (action) {
    case 'acceptOnline':
      return <AcceptOnline {...p} />
    case 'cancel':
      return <CancelRequest {...p} />
    case 'precheck':
      return <Precheck {...p} />
    case 'requestInfo':
      return <RequestInfo {...p} />
    case 'infoSupplied':
      return <InfoSupplied {...p} />
    case 'assignDiagnosis':
      return <Assign {...p} kind='diagnosis' />
    case 'assignRepair':
      return <Assign {...p} kind='repair' />
    case 'diagnosis':
      return <Diagnosis {...p} />
    case 'eligibility':
      return <Eligibility {...p} />
    case 'sendQuote':
      return <SendQuote {...p} />
    case 'quoteResponse':
      return <QuoteResponse {...p} />
    case 'returnConfirm':
      return <ReturnConfirm {...p} />
    case 'startRepair':
      return <StartRepair {...p} />
    case 'finishRepair':
      return <FinishRepair {...p} />
    case 'qc':
      return <Qc {...p} />
    case 'handover':
      return <Handover {...p} />
    case 'complaint':
      return <Complaint {...p} />
    case 'planChange':
    case 'planReview':
    case 'planSendQuote':
    case 'planResponse':
      return <PlanChangeDialog action={action} {...p} />
    default:
      return null
  }
}
