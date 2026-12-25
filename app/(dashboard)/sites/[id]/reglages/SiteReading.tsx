// What the tool has read of the site, and how to read it again. The pages
// themselves are a view of the « Pages » tab (../pages/SiteInventory.tsx).

import { loadSiteInventory } from '@/lib/existing/inventory'
import { projectInventory } from '@/app/api/sites/[id]/inventory/project'
import type { InventorySummary } from '@/app/api/sites/[id]/inventory/types'
import { Button } from '@/components/ui'
import type { ConnectionLine } from '@/lib/google/connection-state'
import { counted } from '@/lib/home/state'
import { longDay } from '@/lib/keywords/labels'
import { pagesHref } from '@/lib/pages/state'
import { parisTime } from '@/src/core/domain/keywords/queue'
import { RefreshPagesButton } from '../../RefreshPagesButton'
import { SettingsRow } from './SettingsRow'

export async function SiteReading({ siteId }: { siteId: string }) {
  const { summary } = projectInventory(await loadSiteInventory(siteId), { page: 1, pageSize: 1 })
  const line = describe(summary)
  return (
    <div className="panel">
      <SettingsRow
        title="Pages déjà en ligne"
        state={line}
        actions={
          <>
            <RefreshPagesButton siteId={siteId} />
            {summary.crawledCount ? <Button variant="ghost" href={pagesHref(siteId, { vue: 'site' })}>Voir ces pages</Button> : null}
          </>
        }
      >
        {line.text}
      </SettingsRow>
    </div>
  )
}

function describe({ lastCrawledAt, crawledCount, freshness, truncated }: InventorySummary): ConnectionLine {
  if (!lastCrawledAt) return { tone: 'warning', label: 'Jamais lues', text: 'L’outil vérifie chaque adresse avant d’écrire, mais ne sait pas quels sujets sont déjà traités : lancez une lecture.' }
  const when = `Site lu le ${longDay(parisTime(new Date(lastCrawledAt)).day)}`
  if (!crawledCount) return { tone: 'warning', label: 'Aucune trouvée', text: `${when}, sans y trouver de page : il est neuf, ou l’outil n’a pas pu le lire. Vérifiez son adresse, ci-dessus.` }
  const found = `${when} : ${counted(crawledCount, 'page', 'trouvée')}${truncated ? ', et il y en a d’autres' : ''}.`
  return freshness === 'fresh'
    ? { tone: 'good', label: 'À jour', text: `${found} L’outil n’écrit pas une page qui existe déjà.` }
    : { tone: 'warning', label: 'Lecture ancienne', text: `${found} Relisez-le pour que l’outil n’écrive pas une page ajoutée depuis.` }
}
