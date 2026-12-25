import Link from 'next/link'
import './page-rows.css'

export const ROWS = 20

/** The page shown: never past the last one, whatever the address asks. */
export const pageOf = (asked: number, total: number) => Math.min(asked, Math.max(1, Math.ceil(total / ROWS)))

export function Pager({ page, total, hrefOf }: { page: number; total: number; hrefOf: (page: number) => string }) {
  if (total <= ROWS) return null
  return (
    <nav aria-label="Suite de la liste" className="pages__pager">
      <span className="pages__note">{(page - 1) * ROWS + 1} à {Math.min(page * ROWS, total)} sur {total.toLocaleString('fr-FR')}</span>
      <span className="pages__links">
        {page > 1 && <Link href={hrefOf(page - 1)} className="btn-secondary btn-sm">Précédentes</Link>}
        {page * ROWS < total && <Link href={hrefOf(page + 1)} className="btn-secondary btn-sm">Suivantes</Link>}
      </span>
    </nav>
  )
}
