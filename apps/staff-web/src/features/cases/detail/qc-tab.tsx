import { Check, CircleX } from 'lucide-react'
import { fmtDateTime } from '@/domain/model/format'
import type { WarrantyCase } from '@/domain/model/types'
import { Empty, Pill, Section, useName } from '@/components/woms'
import { PhotoGallery } from '../components/photo-picker'

export function QcTab({ c }: { c: WarrantyCase }) {
  const name = useName()
  if (!c.qc.length) return <Empty className='bg-card rounded-lg border'>Chưa kiểm tra chất lượng.</Empty>
  return (
    <div className='grid gap-4'>
      {c.qc
        .slice()
        .reverse()
        .map((q) => (
          <Section key={q.round} title={`Lần ${q.round}`} description={`${name(q.by)} · ${fmtDateTime(q.at)}`} actions={<Pill tone={q.pass ? 'done' : 'bad'}>{q.pass ? 'Đạt' : 'Không đạt'}</Pill>}>
            {q.defect && <p className='border-destructive/30 bg-destructive/5 text-destructive mb-3 rounded-md border px-3 py-2 text-sm'>Lỗi còn tồn tại: {q.defect}</p>}
            {q.photos?.length ? (
              <div className='mb-3'>
                <PhotoGallery photos={q.photos} />
              </div>
            ) : null}
            <ul className='grid gap-1 text-sm'>
              {q.items.map((i) => (
                <li key={i.label} className='flex gap-2'>
                  {i.pass ? <Check className='mt-0.5 size-4 text-emerald-600' aria-label='Đạt' /> : <CircleX className='text-destructive mt-0.5 size-4' aria-label='Không đạt' />}
                  <span>
                    {i.label}
                    {i.note && <span className='text-muted-foreground'> · {i.note}</span>}
                  </span>
                </li>
              ))}
            </ul>
          </Section>
        ))}
    </div>
  )
}
