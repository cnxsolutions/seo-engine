import type { ReactNode } from 'react'
import { LeadsTabs } from '@/components/leads/LeadsTabs'
import './leads.css'

export default function LeadsLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <LeadsTabs />
      {children}
    </>
  )
}
