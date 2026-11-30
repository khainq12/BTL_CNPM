import { Link } from '@tanstack/react-router'
import { useDb, useMe } from '@/api/hooks'
import { fmtDateTime } from '@/domain/model/format'
import { DEVICE_KIND_LABEL, WARRANTY_CHECK_LABEL } from '@/domain/model/catalog'
import type { WarrantyCase } from '@/domain/model/types'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { InfoList, Section, useName } from '@/components/woms'
import { PhotoGallery } from '../components/photo-picker'
import { canSeeCustomer } from '../logic'

export function Overview({ c }: { c: WarrantyCase }) {
  const db = useDb()
  const me = useMe()
  const name = useName()
  const cu = db.customers.find((x) => x.id === c.customerId)!
  const dev = db.devices.find((x) => x.id === c.deviceId)!
  return (
    <>
      {c.infoRequest && (
        <Alert variant='warning' role='status'>
          <AlertDescription className='block'>
            <span className='font-medium'>Đang chờ khách bổ sung:</span> {c.infoRequest}
          </AlertDescription>
        </Alert>
      )}
      <div className='grid gap-4 md:grid-cols-2'>
        <Section title='Thiết bị'>
          <InfoList
            rows={[
              ['Loại', DEVICE_KIND_LABEL[dev.kind]],
              ['Hãng, model', `${dev.brand} ${dev.model}`],
              ['Serial', <span className='font-mono'>{dev.serial}</span>],
              ['Ngày mua', dev.purchaseDate ? new Date(dev.purchaseDate).toLocaleDateString('vi-VN') : 'Chưa có chứng từ'],
              ['Lịch sử', <Link to='/thiet-bi/$id' params={{ id: dev.id }} className='underline underline-offset-4'>Xem các lần bảo hành trước</Link>],
            ]}
          />
        </Section>
        <Section title='Khách hàng'>
          {canSeeCustomer(me) ? (
            <InfoList
              rows={[
                ['Họ tên', <Link to='/khach-hang/$id' params={{ id: cu.id }} className='underline underline-offset-4'>{cu.name}</Link>],
                ['Điện thoại', cu.phone],
                ['Email', cu.email],
                ['Kênh', c.channel === 'ONLINE' ? 'Trực tuyến' : 'Tại quầy'],
              ]}
            />
          ) : (
            <p className='text-muted-foreground text-sm'>Thông tin liên hệ của khách được ẩn với vai trò của bạn.</p>
          )}
        </Section>
      </div>
      <Section title='Tiếp nhận'>
        <InfoList
          rows={[
            ['Lỗi khách báo', c.symptom],
            ['Tình trạng ngoài', c.condition || '—'],
            ['Phụ kiện', c.noAccessories ? 'Không có phụ kiện' : c.accessories.join(', ') || '—'],
            ['Ảnh hiện trạng', <PhotoGallery photos={c.photos} />],
            ['Tiếp nhận', c.receivedAt ? `${fmtDateTime(c.receivedAt)} · ${name(c.receivedBy)}` : 'Chưa nhận máy'],
            ['Kiểm tra sơ bộ', c.precheck ? `${WARRANTY_CHECK_LABEL[c.precheck.warranty]}. ${c.precheck.note}` : 'Chưa kiểm tra'],
          ]}
        />
      </Section>
    </>
  )
}
