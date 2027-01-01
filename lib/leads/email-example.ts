// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — the example Paramètres sends to CNX's own box (P9c)
// ─────────────────────────────────────────────────────────────────────────────
//
// The real template and the real signature, on an invented company: how it looks
// in Gmail and on a phone is seen there, before a prospect sees it. There is no
// audit behind it, so every link opens the privacy page — still on the
// prospecting name, which shows whether Brevo rewrote them (R9).

import type { OutgoingEmail } from '@/lib/email/templates'
import { buildReport } from '@/src/core/domain/leads/audit'
import type { Signature } from '@/src/core/domain/leads/signature'
import { renderProspectEmail } from './email'
import { LEADS_PRIVACY_PATH } from './gate'

const RIVAL = { rank: 1, name: 'Exemple Dépannage', website: 'https://exemple-depannage.example/', rating: 4.9, reviews: 130 }

export function exampleEmail({ to, signature, origin, today }: { to: string; signature: Signature; origin: string; today: string }): OutgoingEmail {
  const page = `${origin}${LEADS_PRIVACY_PATH}`
  const report = buildReport(
    {
      state: 'open', announcement: null,
      siteUrl: 'https://exemple-plomberie.example/',
      https: true,
      responseMs: 400,
      title: 'Exemple Plomberie, plombier à Troyes',
      titleSaysMore: true,
      metaDescription: 'Dépannage, installation et entretien de plomberie à Troyes et alentour.',
      wordCount: 420,
      internalPages: 3,
      sitemapPages: null,
      hasViewport: true,
      robotsNoindex: false,
      phoneTappable: true,
    },
    today,
    {
      place: { query: 'plombier Troyes', outcome: 'absent', rank: null, resultsRead: 60, readOn: today, own: null, leaders: [RIVAL], competitor: RIVAL },
      shop: null,
      demand: { low: 100, high: 1_000, readOn: today },
      rivalPages: 55,
      rivalTest: { speed: 41, accessibility: 80, quality: 78, seo: 92, mainContentMs: 7_700 },
      test: { speed: 88, accessibility: 95, quality: 96, seo: 100, mainContentMs: 2_400 },
    },
  )
  const email = renderProspectEmail({
    to,
    companyName: 'Exemple Plomberie',
    domain: 'exemple-plomberie.example',
    report,
    links: { audit: page, unsubscribePage: page, unsubscribeOneClick: page, privacy: page },
    signature,
  })
  // Without the unsubscribe headers: there is nobody to unsubscribe.
  return { ...email, subject: `[Exemple] ${email.subject}`, headers: {} }
}
