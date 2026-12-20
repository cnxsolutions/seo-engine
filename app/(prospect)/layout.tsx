import type { Metadata } from 'next'
// The hero register of the status pages (AuthShell) lives with the client space.
import '../(espace)/espace.css'
import './prospect.css'

/**
 * Everything a prospect sees, on the prospecting name (lib/leads/gate.ts): the
 * audit of their site, the unsubscribe, the privacy policy. No operator rail,
 * no client script of ours, never indexed — an audit names a company.
 */
export const metadata: Metadata = {
  robots: { index: false, follow: false },
}

export default function ProspectLayout({ children }: { children: React.ReactNode }) {
  return children
}
