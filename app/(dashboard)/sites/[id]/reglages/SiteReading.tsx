// La lecture du site : quand l'outil a vu ses pages, et comment les relire.
// L'inventaire lui-même est une vue de l'onglet « Pages » (../pages/SiteInventory.tsx).

import Link from 'next/link'
import { loadSiteInventory } from '@/lib/existing/inventory'
import { projectInventory } from '@/app/api/sites/[id]/inventory/project'
import type { InventorySummary } from '@/app/api/sites/[id]/inventory/types'
import { counted } from '@/lib/home/state'
import { longDay } from '@/lib/keywords/labels'
import { pagesHref } from '@/lib/pages/state'
import { parisTime } from '@/src/core/domain/keywords/queue'
import { RefreshPagesButton } from '../../RefreshPagesButton'

export async function SiteReadingSection({ siteId }: { siteId: string }) {
  const { summary } = projectInventory(await loadSiteInventory(siteId), { page: 1, pageSize: 1 })
  return (
    <section id="analyse" className="settings-section" aria-labelledby="h-analyse">
      <div className="settings-section__head">
        <h3 id="h-analyse" className="settings-section__title">Lecture du site</h3>
        <div className="settings-section__actions"><RefreshPagesButton siteId={siteId} /></div>
      </div>
      <p className="meta settings-section__lead">
        {describe(summary)}{' '}
        {summary.crawledCount ? <Link href={pagesHref(siteId, { vue: 'site' })} className="btn-link">Voir ces pages</Link> : null}
      </p>
    </section>
  )
}

function describe({ lastCrawledAt, crawledCount, freshness, truncated }: InventorySummary): string {
  if (!lastCrawledAt) return 'L’outil n’a jamais lu ce site. Il vérifie chaque adresse avant d’écrire, mais ne sait pas quels sujets sont déjà traités : lancez une lecture.'
  const when = `Site lu le ${longDay(parisTime(new Date(lastCrawledAt)).day)}`
  if (!crawledCount) return `${when}, sans y trouver de page : il est neuf, ou l’outil n’a pas pu le lire. Vérifiez son adresse, ci-dessus.`
  const found = `${when} : ${counted(crawledCount, 'page', 'trouvée')}${truncated ? ', et il y en a d’autres' : ''}.`
  return freshness === 'fresh'
    ? `${found} L’outil n’écrit pas une page qui existe déjà.`
    : `${found} C’est ancien : relisez-le pour que l’outil n’écrive pas une page ajoutée depuis.`
}
