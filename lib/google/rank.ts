/** « 1re », « 12e »: a rank in Google as people say it. No reader needs its decimals. */
export function ordinal(position: number): string {
  const rank = Math.max(1, Math.round(position))
  return rank === 1 ? '1re' : `${rank.toLocaleString('fr-FR')}e`
}

export const place = (position: number): string => `${ordinal(position)} place`
