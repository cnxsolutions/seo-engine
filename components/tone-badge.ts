import type { TrackingTone } from '@/lib/google/tracking'

/** The badge a verdict wears, the same on every screen that shows one. */
export const TONE_BADGE: Record<TrackingTone, string> = {
  good: 'badge badge-success',
  info: 'badge badge-info',
  warning: 'badge badge-warning',
  critical: 'badge badge-danger',
  muted: 'badge badge-muted',
}
