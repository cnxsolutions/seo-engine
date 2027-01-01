import { ExternalLink } from 'lucide-react'
import { STANDING_TEXT } from '@/lib/leads/labels'

/** A link to a stranger's page, told as such. `href` was checked to be `http(s)` when it was read (R13). */
export function OutsideLink({ href, children }: { href: string; children: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow">
      {children} <ExternalLink size={13} aria-hidden="true" />
      <span className="sr-only">{STANDING_TEXT.newTab}</span>
    </a>
  )
}
