'use client'

import { Fragment, useEffect, useState } from 'react'
import { Notice } from '@/components/ui'
import type { PageText } from '@/lib/pages/read'
import type { ReadingBlock, ReadingLine } from '@/lib/pages/reading'
import { ask, reasonOf } from '../ask'
import { ResearchSheet } from './ResearchSheet'

type Reading = { status: 'loading' } | { status: 'failed'; reason: string } | { status: 'read'; text: PageText }

const number = new Intl.NumberFormat('fr-FR')

/** The text of a page, read when it is opened. `asksToCompare`: it is still time to say it resembles another. */
export function PageReader({ textId, asksToCompare }: { textId: string; asksToCompare: boolean }) {
  const [reading, setReading] = useState<Reading>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let shown = true
    ask<PageText>(`/api/generations/${textId}/text`, 'GET')
      .then((text) => { if (shown) setReading({ status: 'read', text }) })
      .catch((error: unknown) => { if (shown) setReading({ status: 'failed', reason: reasonOf(error) }) })
    return () => { shown = false }
  }, [textId, attempt])

  if (reading.status === 'loading') return <p className="page-panel__text" role="status">Lecture de la page…</p>
  if (reading.status === 'failed') {
    const again = () => {
      setReading({ status: 'loading' })
      setAttempt(attempt + 1)
    }
    return <Notice inline tone="critical" title="Page illisible" body={reading.reason} action={{ label: 'Réessayer', onClick: again }} />
  }

  const { title, description, words, blocks, close, research } = reading.text
  return (
    <>
      {asksToCompare && close.length > 0 && (
        <Notice inline tone="warning" title="Elle ressemble à une page du site" body={`Comparez-la avec ${new Intl.ListFormat('fr-FR').format(close)} avant de publier : deux pages trop proches se gênent dans Google.`} />
      )}
      <div className="page-google">
        <h4 className="page-panel__title">Ce que Google affichera</h4>
        <p className="page-google__title">{title}</p>
        <p className="page-google__description">{description}</p>
      </div>
      <div>
        <h4 className="page-panel__title">Le texte, {number.format(words)} mots</h4>
        {/* Focusable: a box that scrolls must scroll from the keyboard too. */}
        <div className="page-text" tabIndex={0} role="region" aria-label={`Texte de « ${title} »`}>
          {blocks.map((block, index) => <Block key={index} block={block} />)}
        </div>
      </div>
      <ResearchSheet research={research} />
    </>
  )
}

function Block({ block }: { block: ReadingBlock }) {
  switch (block.kind) {
    // The headings of the page are not those of the console: they are shown as text, and named by their size.
    case 'heading': return <p className={`page-text__heading page-text__heading--${Math.min(block.level, 4)}`}><Line line={block.line} /></p>
    case 'paragraph': return <p><Line line={block.line} /></p>
    case 'list': {
      const items = block.items.map((item, index) => <li key={index}><Line line={item} /></li>)
      return block.ordered ? <ol>{items}</ol> : <ul>{items}</ul>
    }
    case 'table':
      return (
        <div className="scroll-x">
          <table className="data-table">
            {block.head && <thead><tr>{block.head.map((cell, index) => <th key={index} scope="col"><Line line={cell} /></th>)}</tr></thead>}
            <tbody>{block.rows.map((row, index) => <tr key={index}>{row.map((cell, column) => <td key={column}><Line line={cell} /></td>)}</tr>)}</tbody>
          </table>
        </div>
      )
  }
}

function Line({ line }: { line: ReadingLine }) {
  return line.map(({ text, strong, href }, index) => {
    const said = strong ? <strong>{text}</strong> : text
    return href
      ? <a key={index} href={href} target="_blank" rel="noopener noreferrer">{said}</a>
      : <Fragment key={index}>{said}</Fragment>
  })
}
