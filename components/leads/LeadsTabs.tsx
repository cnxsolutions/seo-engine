'use client'

import { usePathname } from 'next/navigation'
import { TabNav } from '@/components/ui'
import { activeLeadsTab, LEADS_TABS } from './leads-tabs'

export function LeadsTabs() {
  return <TabNav ariaLabel="Sections de la prospection" active={activeLeadsTab(usePathname()) ?? ''} items={LEADS_TABS.map((tab) => ({ ...tab }))} />
}
