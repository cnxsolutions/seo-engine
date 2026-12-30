// The four screens of « Prospection », in the order a prospect goes through them.
// Pure: which tab a path belongs to is the one rule that can be wrong in silence.

export const LEADS_TABS = [
  { id: 'collecte', label: 'Vue d’ensemble', href: '/leads' },
  { id: 'audits', label: 'Audits', href: '/leads/audits' },
  { id: 'envois', label: 'E-mails', href: '/leads/envois' },
  { id: 'suivi', label: 'Suivi', href: '/leads/suivi' },
] as const

export type LeadsTabId = (typeof LEADS_TABS)[number]['id']

/** Null for a path that is none of them: no tab then claims to be the current page. */
export function activeLeadsTab(pathname: string): LeadsTabId | null {
  const path = pathname.replace(/\/+$/, '')
  return LEADS_TABS.find(({ href }) => href === path)?.id ?? null
}
