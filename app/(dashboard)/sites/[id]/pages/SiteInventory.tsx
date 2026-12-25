// ─────────────────────────────────────────────────────────────────────────────
// Les pages que l'outil a vues sur le site, écrites par lui ou non
//
// Un inventaire, pas une liste d'actions : il sert à ne pas écrire une page qui
// existe déjà (décision du propriétaire, 17/10/2026). Sa mise à jour est dans
// les réglages du site.
// ─────────────────────────────────────────────────────────────────────────────

import Link from 'next/link'
import { INVENTORY_PAGE_SIZE, projectInventory } from '@/app/api/sites/[id]/inventory/project'
import type { InventoryEntryDto } from '@/app/api/sites/[id]/inventory/types'
import { Button, EmptyState } from '@/components/ui'
import { loadSiteInventory } from '@/lib/existing/inventory'
import { counted } from '@/lib/home/state'
import { longDay } from '@/lib/keywords/labels'
import { pagesHref } from '@/lib/pages/state'
import { parisTime } from '@/src/core/domain/keywords/queue'

export async function SiteInventory({ siteId, search, page }: { siteId: string; search: string; page: number }) {
  const inventory = await loadSiteInventory(siteId)
  const { summary, entries, total, pageSize, page: shown } = projectInventory(inventory, { page, pageSize: INVENTORY_PAGE_SIZE, q: search || undefined })
  const settings = `/sites/${siteId}/reglages#analyse`
  const last = Math.max(1, Math.ceil(total / pageSize))
  const hrefOf = (wanted: number) => pagesHref(siteId, { vue: 'site', q: search || undefined, page: wanted })

  if (entries.length === 0 && !search) {
    return (
      <EmptyState
        title={summary.lastCrawledAt ? 'Aucune page trouvée sur le site' : 'Ce site n’a jamais été lu'}
        description={summary.lastCrawledAt
          ? 'Le site est neuf, ou l’outil n’a pas pu le lire. Vérifiez son adresse, puis relancez la lecture.'
          : 'L’outil ne connaît pas encore ses pages. Lancez une lecture : il évitera d’écrire ce qui existe déjà.'}
        action={{ label: 'Lire le site', href: settings }}
      />
    )
  }

  return (
    <section className="pages" aria-label="Pages trouvées sur le site">
      <div className="pages__bar">
        <form method="GET" role="search" className="pages__search">
          <input type="hidden" name="vue" value="site" />
          <input type="search" name="q" className="input" defaultValue={search} placeholder="Une adresse, un titre" aria-label="Chercher une page du site" />
          <Button type="submit" variant="secondary">Chercher</Button>
        </form>
        <p className="pages__note">
          {summary.lastCrawledAt ? `Site lu le ${longDay(parisTime(new Date(summary.lastCrawledAt)).day)}.` : 'Site jamais lu.'}{' '}
          <Link href={settings} className="btn-link pages__link">Relire le site</Link>
        </p>
      </div>

      {entries.length === 0 ? (
        <p className="panel pages__empty"><strong>Aucune page pour « {search} »</strong><Link href={pagesHref(siteId, { vue: 'site' })} className="btn-link pages__link">Voir toutes les pages</Link></p>
      ) : (
        <ul className="panel page-rows">
          {entries.map((entry) => <InventoryRow key={entry.path} entry={entry} />)}
        </ul>
      )}
      {last > 1 && (
        <nav aria-label="Suite de la liste" className="pages__pager">
          <span className="pages__note">{(shown - 1) * pageSize + 1} à {Math.min(shown * pageSize, total)} sur {counted(total, 'page')}</span>
          <span className="pages__links">
            {shown > 1 && <Link href={hrefOf(shown - 1)} className="btn-secondary btn-sm">Précédentes</Link>}
            {shown < last && <Link href={hrefOf(shown + 1)} className="btn-secondary btn-sm">Suivantes</Link>}
          </span>
        </nav>
      )}
    </section>
  )
}

function InventoryRow({ entry: { path, url, title, noindex, canonicalPath, origin } }: { entry: InventoryEntryDto }) {
  const remarks = [
    noindex && 'cachée à Google',
    canonicalPath !== null && canonicalPath !== path && `Google est renvoyé vers ${canonicalPath}`,
    // An address without a page: the tool keeps it for one it is about to write.
    !url && 'adresse réservée, pas encore en ligne',
    origin === 'engine' && 'écrite par l’outil',
  ].filter(Boolean)
  return (
    <li className="page-row">
      <div className="page-row__line page-row__line--inventory">
        <div className="page-row__main">
          <h3 className="page-row__title">{title ?? path}</h3>
          <p className="page-row__text">{[title && path, ...remarks].filter(Boolean).join(' · ')}</p>
        </div>
        {url && <a href={url} target="_blank" rel="noopener noreferrer" className="btn-secondary page-row__action">Ouvrir la page</a>}
      </div>
    </li>
  )
}
