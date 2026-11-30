import { createFileRoute } from '@tanstack/react-router'
import { Alerts } from '@/features/alerts'

export const Route = createFileRoute('/_authenticated/canh-bao')({
  component: Alerts,
})
