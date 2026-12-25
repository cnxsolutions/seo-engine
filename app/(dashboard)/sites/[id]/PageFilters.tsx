import Link from 'next/link'
import './page-rows.css'

/** The filters of a list, each with its count: links, so a view is shared and survives a reload. */
export function PageFilters<Id extends string>({ label, filters, active, counts, hrefOf }: {
  label: string
  filters: ReadonlyArray<{ id: Id; label: string }>
  active: Id
  counts: Readonly<Record<Id, number>>
  hrefOf: (id: Id) => string
}) {
  return (
    <nav aria-label={label}>
      <ul className="page-filters">
        {filters.map(({ id, label: name }) => (
          <li key={id}>
            <Link href={hrefOf(id)} className="page-filter" aria-current={id === active ? 'page' : undefined}>
              {name} <span className="page-filter__count">{counts[id].toLocaleString('fr-FR')}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}
