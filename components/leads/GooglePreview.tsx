import { AUDIT_PAGE_TEXT as TEXT } from '@/lib/leads/audit-text'
import type { SeenHome } from '@/src/core/domain/leads/audit'

/** About what Google shows of a title and of a description, in characters. */
const TITLE_SHOWN = 60
const DESCRIPTION_SHOWN = 155

/** The site's own title and description, cut where a results page cuts them. */
export function GooglePreview({ domain, seen }: { domain: string; seen: SeenHome }) {
  return (
    <figure className="prospect-preview">
      <figcaption className="prospect-preview__caption">{TEXT.previewTitle}</figcaption>
      <div className="prospect-preview__result">
        <p className="prospect-preview__site">{domain}</p>
        <p className={seen.title ? 'prospect-preview__title' : 'prospect-preview__missing'}>
          {seen.title ? cut(seen.title, TITLE_SHOWN) : TEXT.previewNoTitle}
        </p>
        <p className={seen.description ? 'prospect-preview__description' : 'prospect-preview__missing'}>
          {seen.description ? cut(seen.description, DESCRIPTION_SHOWN) : TEXT.previewNoDescription}
        </p>
      </div>
      <p className="prospect-preview__note">{TEXT.previewNote}</p>
    </figure>
  )
}

/** Cut at a word, with an ellipsis, as Google does. */
function cut(text: string, max: number): string {
  if (text.length <= max) return text
  const head = text.slice(0, max)
  const space = head.lastIndexOf(' ')
  return `${(space > max / 2 ? head.slice(0, space) : head).replace(/[\s,;:|–—-]+$/, '')}…`
}
