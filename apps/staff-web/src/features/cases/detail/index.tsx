// Trang chi tiết phiếu: khung trang, thanh thao tác và các thẻ.
import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { cn } from '@/lib/utils'
import { useDb, useMe } from '@/api/hooks'
import { openChange } from '@/domain/rules/plan-change'
import { fmtDateTime } from '@/domain/model/format'
import { DEVICE_KIND_LABEL } from '@/domain/model/catalog'
import { slaInfo } from '@/domain/rules/sla'
import { CASE_STATUS } from '@/domain/model/statuses'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { DeviceIcon, Empty, Guard, PageShell, Pill, Section, SlaMeter, StatusBadge } from '@/components/woms'
import { ActionDialog } from '../dialogs'
import { CHANGE_STATUS } from '../components/plan-change-list'
import { type ActionKey, canSeeCustomer, canViewCase, nextActions } from '../logic'
import { Stepper } from './stepper'
import { Overview } from './overview-tab'
import { DiagnosisTab } from './diagnosis-tab'
import { WarrantyTab } from './warranty-tab'
import { WoTab } from './work-order-tab'
import { QcTab } from './qc-tab'
import { HandoverTab } from './handover-tab'
import { HistoryTab } from './history-tab'

export function CaseDetail({ id }: { id: string }) {
  return (
    <Guard page='caseDetail'>
      <Detail key={id} id={id} />
    </Guard>
  )
}

// Nút đề nghị hủy: viền và chữ màu cảnh báo để không lẫn với thao tác thường.
const CANCEL_TONE = 'text-destructive hover:text-destructive border-destructive/30 hover:bg-destructive/5'

function Detail({ id }: { id: string }) {
  const db = useDb()
  const me = useMe()
  const [action, setAction] = useState<ActionKey | null>(null)
  const [tab, setTab] = useState('overview')
  const c = db.cases.find((x) => x.id === id)
  const wo = db.workOrders.find((w) => w.id === c?.workOrderId)

  if (!c || !canViewCase(me, c, wo))
    return (
      <PageShell title='Không mở được phiếu' crumbs={[{ label: 'Hộp việc', to: '/' }]}>
        <Empty className='bg-card rounded-lg border'>Phiếu không tồn tại hoặc bạn không được giao xử lý phiếu này (BR-27).</Empty>
      </PageShell>
    )

  const cu = db.customers.find((x) => x.id === c.customerId)!
  const dev = db.devices.find((x) => x.id === c.deviceId)!
  const actions = nextActions(me, c, wo)
  const sla = slaInfo(c)
  const change = openChange(c)
  // Kho: thao tác linh kiện nằm ở thẻ "Lệnh sửa chữa" (WoParts), không mở hộp thoại riêng.
  const openParts = () => {
    setTab('wo')
    requestAnimationFrame(() => (document.getElementById('wo-parts') ?? document.getElementById('case-tabs'))?.scrollIntoView({ block: 'start' }))
  }

  return (
    <PageShell
      title={
        <span className='flex flex-wrap items-center gap-x-3 gap-y-1'>
          <DeviceIcon kind={dev.kind} className='size-9 rounded-lg [&_svg]:size-5' />
          <span className='tabular-nums'>{c.code}</span>
          <StatusBadge status={c.status} />
          {change && <Pill tone='wait'>{CHANGE_STATUS[change.status][0]} đổi phương án</Pill>}
        </span>
      }
      description={`${DEVICE_KIND_LABEL[dev.kind]} ${dev.brand} ${dev.model}${canSeeCustomer(me) ? ` · ${cu.name}` : ''}`}
      crumbs={[{ label: me.role === 'KTV' ? 'Việc của tôi' : me.role === 'KHO' ? 'Yêu cầu linh kiện' : me.role === 'QC' ? 'Chờ kiểm tra chất lượng' : 'Danh sách phiếu', to: me.role === 'KTV' ? '/viec-cua-toi' : me.role === 'KHO' ? '/kho/yeu-cau' : me.role === 'QC' ? '/kiem-dinh' : '/phieu' }, { label: c.code }]}
    >
      <Stepper c={c} />

      <div className='grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start'>
        <Tabs id='case-tabs' value={tab} onValueChange={setTab} className='min-w-0 scroll-mt-20'>
          <div className='overflow-x-auto border-b'>
            <TabsList className='h-auto w-max justify-start gap-0.5 rounded-none bg-transparent p-0'>
              <Tab value='overview' label='Tổng quan' />
              <Tab value='diag' label='Chẩn đoán' empty={!c.diagnosis} />
              <Tab value='warranty' label='Bảo hành và báo giá' empty={!c.eligibility && !c.quotes.length} count={c.quotes.length} />
              <Tab value='wo' label='Lệnh sửa chữa' empty={!wo} />
              <Tab value='qc' label='Kiểm tra chất lượng' empty={!c.qc.length} count={c.qc.length} />
              <Tab value='handover' label='Bàn giao' empty={!c.handover && !c.returnConclusion} />
              <Tab value='history' label='Lịch sử' />
            </TabsList>
          </div>
          <TabsContent value='overview' className='mt-4 grid gap-4'>
            <Overview c={c} />
          </TabsContent>
          <TabsContent value='diag' className='mt-4'>
            <DiagnosisTab c={c} />
          </TabsContent>
          <TabsContent value='warranty' className='mt-4'>
            <WarrantyTab c={c} />
          </TabsContent>
          <TabsContent value='wo' className='mt-4'>
            {wo ? <WoTab c={c} wo={wo} /> : <Empty className='bg-card rounded-lg border'>Chưa có lệnh sửa chữa. Lệnh được lập khi phương án sửa được xác nhận.</Empty>}
          </TabsContent>
          <TabsContent value='qc' className='mt-4'>
            <QcTab c={c} />
          </TabsContent>
          <TabsContent value='handover' className='mt-4'>
            <HandoverTab c={c} />
          </TabsContent>
          <TabsContent value='history' className='mt-4'>
            <HistoryTab c={c} />
          </TabsContent>
        </Tabs>

        <aside className='order-first grid gap-4 lg:sticky lg:top-20 lg:order-none'>
          <Section title='Việc cần làm' className={cn(actions.length === 0 && 'bg-muted/30')}>
            {actions.length === 0 ? (
              <p className='text-muted-foreground text-sm'>
                {change
                  ? `Đề xuất đổi phương án #${change.no} đang ở bước "${CHANGE_STATUS[change.status][0].toLowerCase()}". Kỹ thuật viên tạm ngừng cho tới khi có kết quả.`
                  : CASE_STATUS[c.status].owner.length
                  ? `Phiếu đang chờ ${CASE_STATUS[c.status].owner.map((r) => ({ TN: 'tiếp nhận', CSKH: 'CSKH', DP: 'điều phối', KTV: 'kỹ thuật viên', KHO: 'kho', QC: 'QC', QL: 'quản lý' })[r]).join(' hoặc ')} xử lý. Vai trò của bạn không có thao tác ở bước này.`
                  : 'Phiếu đã kết thúc.'}
              </p>
            ) : (
              <div className='grid gap-2'>
                {actions.map((a) =>
                  a.key === 'approval' ? (
                    <Button key={a.key} asChild>
                      <Link to='/phe-duyet'>{a.label}</Link>
                    </Button>
                  ) : a.disabled ? (
                    <div key={a.key} className='grid gap-1'>
                      <Button variant={a.primary ? 'default' : 'outline'} disabled aria-describedby={`${a.key}-why`} className={cn(a.key === 'cancel' && CANCEL_TONE)}>
                        {a.label}
                      </Button>
                      <p id={`${a.key}-why`} className='text-muted-foreground text-xs'>
                        {a.disabled}
                      </p>
                    </div>
                  ) : (
                    <Button key={a.key} variant={a.primary ? 'default' : 'outline'} className={cn(a.key === 'cancel' && CANCEL_TONE)} onClick={() => (a.key === 'warehouse' ? openParts() : setAction(a.key))}>
                      {a.label}
                    </Button>
                  )
                )}
              </div>
            )}
          </Section>
          <Section title='Thời hạn xử lý'>
            <div className='grid gap-2 text-sm'>
              <SlaMeter c={c} />
              <p className='text-muted-foreground'>{sla.detail}</p>
              {sla.dueAt && <p>Hạn: {fmtDateTime(sla.dueAt)}</p>}
              {c.sla.pauses.map((p, i) => (
                <p key={i} className='text-muted-foreground text-xs'>
                  Tạm dừng {p.reason === 'CHO_LINH_KIEN' ? 'chờ linh kiện' : 'chờ xác nhận giá'}: {fmtDateTime(p.start)} → {p.end ? fmtDateTime(p.end) : 'đang dừng'}
                </p>
              ))}
            </div>
          </Section>
        </aside>
      </div>

      {action && <ActionDialog key={action} action={action} c={c} wo={wo} onClose={() => setAction(null)} />}
    </PageShell>
  )
}

// Thẻ kiểu gạch chân. Thẻ có dữ liệu chữ đậm hơn thẻ chưa có (vẫn bấm được); số lần nếu có nhiều bản ghi.
function Tab({ value, label, empty, count }: { value: string; label: string; empty?: boolean; count?: number }) {
  return (
    <TabsTrigger
      value={value}
      className={cn(
        'hover:text-foreground data-[state=active]:text-foreground data-[state=active]:after:bg-primary focus-visible:ring-inset focus-visible:outline-none data-[state=active]:font-medium dark:data-[state=active]:text-foreground relative h-10 flex-none rounded-none border-0 bg-transparent px-2 after:absolute after:inset-x-1 after:-bottom-px after:h-0.5 after:rounded-full data-[state=active]:bg-transparent data-[state=active]:shadow-none dark:data-[state=active]:border-0 dark:data-[state=active]:bg-transparent',
        empty ? 'text-muted-foreground font-normal' : 'text-foreground/80 dark:text-foreground/80'
      )}
    >
      {label}
      {count ? <span className='bg-muted text-muted-foreground rounded-full px-1.5 text-[11px] leading-4 tabular-nums'>{count}</span> : null}
    </TabsTrigger>
  )
}
