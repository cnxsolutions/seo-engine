'use client'

import { useLinkStatus } from 'next/link'

/**
 * Inside a `<Link>`: turns while the page it opens is being read. A click that
 * shows nothing is clicked again, and the server then reads the page twice.
 */
export function LinkPending() {
  const { pending } = useLinkStatus()
  return pending ? <span className="link-pending" role="status" aria-label="Chargement" /> : null
}
