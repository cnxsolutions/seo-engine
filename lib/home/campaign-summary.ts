// ─────────────────────────────────────────────────────────────────────────────
// The settings of a campaign, in words: how often it writes, how a page leaves
// SEO Engine - Pure.
// ─────────────────────────────────────────────────────────────────────────────

import { clockLabel } from '@/lib/keywords/labels'
import type { Campaign, ScheduleFrequency } from '@/lib/types'

const FREQUENCY_LABELS: Readonly<Record<ScheduleFrequency, string>> = {
  manual: 'aucune page prévue d’avance',
  daily: 'une page par jour',
  every_2_days: 'une page tous les 2 jours',
  every_3_days: 'une page tous les 3 jours',
  weekly: 'une page par semaine',
  biweekly: 'une page toutes les 2 semaines',
  monthly: 'une page par mois',
  custom: 'une page les jours choisis',
}

/** From Sunday, as `schedule_days` counts them. */
const WEEKDAYS = ['le dimanche', 'le lundi', 'le mardi', 'le mercredi', 'le jeudi', 'le vendredi', 'le samedi']

/** « une page tous les 2 jours, à 9 h », « une page le lundi et le jeudi, à 9 h ». `minutes`: the hour of the campaign. */
export function rhythmLabel({ schedule_frequency: frequency = 'daily', schedule_days: days }: Pick<Campaign, 'schedule_frequency' | 'schedule_days'>, minutes: number): string {
  if (frequency === 'manual') return FREQUENCY_LABELS.manual
  const label = frequency === 'custom' && days?.length
    ? `une page ${new Intl.ListFormat('fr-FR').format(days.map((day) => WEEKDAYS[day]))}`
    : FREQUENCY_LABELS[frequency]
  return `${label}, à ${clockLabel(minutes)}`
}

/** How a written page reaches the site, after its connector and its campaign. */
export function publicationModeOf(
  site: { type: string; auto_promote?: boolean | null } | undefined,
  campaign: Pick<Campaign, 'auto_publish' | 'publish_status'>
): string {
  if (!campaign.auto_publish) return 'manuelle, après relecture'
  if (site?.type === 'nextjs') {
    return site.auto_promote ? 'automatique, en ligne directement' : 'automatique, sur une copie du site à mettre en ligne vous-même'
  }
  switch (campaign.publish_status) {
    case 'draft': return 'automatique, en brouillon WordPress'
    case 'pending': return 'automatique, en attente de relecture WordPress'
    default: return 'automatique, en ligne directement'
  }
}
