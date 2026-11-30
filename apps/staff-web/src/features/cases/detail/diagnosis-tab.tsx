import { useDb } from '@/api/hooks'
import { fmtDateTime, fmtMinutes } from '@/domain/model/format'
import { CAUSE_LABEL } from '@/domain/model/catalog'
import type { WarrantyCase } from '@/domain/model/types'
import { Empty, InfoList, Section, useName } from '@/components/woms'

export function DiagnosisTab({ c }: { c: WarrantyCase }) {
  const name = useName()
  const db = useDb()
  const d = c.diagnosis
  if (!d) return <Empty className='bg-card rounded-lg border'>{c.diagnosisTechId ? `${name(c.diagnosisTechId)} đang chẩn đoán.` : 'Chưa giao kỹ thuật viên chẩn đoán.'}</Empty>
  return (
    <Section title='Biên bản chẩn đoán' description={`${name(d.by)} · ${fmtDateTime(d.at)}`}>
      <InfoList
        rows={[
          ['Nguyên nhân', `${CAUSE_LABEL[d.causeType]}. ${d.cause}`],
          ['Mức độ', { NHE: 'Nhẹ', TRUNG_BINH: 'Trung bình', NANG: 'Nặng' }[d.severity]],
          ['Sửa được', d.repairable ? 'Có' : 'Không sửa được tại trung tâm'],
          ['Phương án', d.plan || '—'],
          [
            'Công việc',
            d.tasks.length ? (
              <ul className='grid gap-1'>
                {d.tasks.map((t, k) => (
                  <li key={k} className='flex justify-between gap-3'>
                    <span>{t.title}</span>
                    <span className='text-muted-foreground shrink-0 tabular-nums'>{fmtMinutes(t.minutes)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              '—'
            ),
          ],
          [
            'Linh kiện',
            d.parts.length ? (
              <ul className='grid gap-1'>
                {d.parts.map((p, k) => (
                  <li key={k} className='flex justify-between gap-3'>
                    <span>{db.parts.find((x) => x.id === p.partId)?.name}</span>
                    <span className='text-muted-foreground shrink-0 tabular-nums'>× {p.qty}</span>
                  </li>
                ))}
              </ul>
            ) : (
              'Không cần'
            ),
          ],
        ]}
      />
    </Section>
  )
}
