import { describe, expect, it } from 'vitest'
import { readPage, type ReadingLine } from './reading'

const SITE = 'https://exemple.fr'
const words = (line: ReadingLine) => line.map(({ text }) => text).join('')

describe('reading a written page', () => {
  it('keeps the headings, the paragraphs and what is stressed', () => {
    expect(readPage('<article><h1>Couvreur à Troyes</h1>\n<p class="reponse-directe">Un toit se refait\n en <strong>trois jours</strong>, devis &amp; échafaudage compris.</p></article>', SITE)).toEqual([
      { kind: 'heading', level: 1, line: [{ text: 'Couvreur à Troyes', strong: false, href: null }] },
      { kind: 'paragraph', line: [
        { text: 'Un toit se refait en ', strong: false, href: null },
        { text: 'trois jours', strong: true, href: null },
        { text: ', devis & échafaudage compris.', strong: false, href: null },
      ] },
    ])
  })

  it('reads a list, and a list within it, as items', () => {
    const [list] = readPage('<ol><li><p>Le devis</p></li><li>Les travaux<ul><li>dépose</li><li>pose</li></ul></li></ol>', SITE)
    expect(list).toMatchObject({ kind: 'list', ordered: true })
    expect(list.kind === 'list' && list.items.map(words)).toEqual(['Le devis', 'Les travaux', 'dépose', 'pose'])
  })

  it('reads a table with its titles', () => {
    const [table] = readPage('<table><thead><tr><th>Toit</th><th>Prix</th></tr></thead><tbody><tr><th>Ardoise</th><td>120 €<br>le m²</td></tr></tbody></table>', SITE)
    expect(table.kind === 'table' && { head: table.head?.map(words), rows: table.rows.map((row) => row.map(words)) })
      .toEqual({ head: ['Toit', 'Prix'], rows: [['Ardoise', '120 € le m²']] })
  })

  it('completes the links of the site, and follows none that is not a page', () => {
    const [paragraph] = readPage('<p><a href="/devis">Devis</a> <a href="javascript:alert(1)">piège</a> <a href=\'https://autre.fr/a?b=1&amp;c=2\'>source</a> <a href="mailto:a@b.fr">écrire</a></p>', SITE)
    expect(paragraph.kind === 'paragraph' && paragraph.line.filter(({ href }) => href)).toEqual([
      { text: 'Devis', strong: false, href: 'https://exemple.fr/devis' },
      { text: 'source', strong: false, href: 'https://autre.fr/a?b=1&c=2' },
    ])
    expect(readPage('<p><a href="/devis">Devis</a></p>', null)).toEqual([{ kind: 'paragraph', line: [{ text: 'Devis', strong: false, href: null }] }])
  })

  it('never returns a script, a style or a comment, and keeps what looks like a tag as text', () => {
    const read = readPage('<style>p{color:red}</style><script>alert("<p>non</p>")</script><!-- <p>caché</p> --><p title="a > b">Moins de 3 < 5 jours &lt;b&gt;</p>', SITE)
    expect(read).toEqual([{ kind: 'paragraph', line: [{ text: 'Moins de 3 < 5 jours <b>', strong: false, href: null }] }])
  })

  it('reads what a truncated page still says', () => {
    expect(readPage('<h2>Nos prix</h2><ul><li>Ardoise<li>Tuile', SITE).map(({ kind }) => kind)).toEqual(['heading', 'list'])
    expect(readPage('', SITE)).toEqual([])
  })
})
