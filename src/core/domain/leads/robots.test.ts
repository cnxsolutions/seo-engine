import { describe, expect, it } from 'vitest'
import { robotsAllows, robotsRules } from './robots'

const allows = (robotsTxt: string, path: string, agent = 'CNXBot') => robotsAllows(robotsRules(robotsTxt, agent), path)

describe('robots.txt', () => {
  it('sans regle, ou avec un Disallow vide, tout est ouvert', () => {
    expect(allows('', '/')).toBe(true)
    expect(allows('User-agent: *\nDisallow:', '/mentions-legales')).toBe(true)
  })

  it('le groupe * s applique a defaut du notre', () => {
    expect(allows('User-agent: *\nDisallow: /', '/')).toBe(false)
    expect(allows('User-agent: *\nDisallow: /wp-admin/', '/contact')).toBe(true)
    expect(allows('User-agent: *\nDisallow: /wp-admin/', '/wp-admin/options.php')).toBe(false)
  })

  it('notre groupe remplace celui de *, sans tenir compte de la casse', () => {
    const txt = 'User-agent: *\nDisallow: /\n\nUser-agent: cnxbot\nAllow: /'
    expect(allows(txt, '/')).toBe(true)
    expect(allows('User-agent: *\nAllow: /\n\nUser-agent: CNXBot\nDisallow: /', '/')).toBe(false)
  })

  it('les lignes User-agent qui se suivent partagent leurs regles', () => {
    const txt = 'User-agent: GPTBot\nUser-agent: CNXBot\nDisallow: /\n\nUser-agent: *\nAllow: /'
    expect(allows(txt, '/')).toBe(false)
  })

  it('la regle la plus longue gagne, et Allow gagne a egalite', () => {
    const txt = 'User-agent: *\nDisallow: /prive\nAllow: /prive/mentions'
    expect(allows(txt, '/prive/mentions-legales')).toBe(true)
    expect(allows(txt, '/prive/autre')).toBe(false)
    expect(allows('User-agent: *\nDisallow: /a\nAllow: /a', '/a')).toBe(true)
  })

  it('comprend * et $', () => {
    expect(allows('User-agent: *\nDisallow: /*.pdf$', '/cgv.pdf')).toBe(false)
    expect(allows('User-agent: *\nDisallow: /*.pdf$', '/cgv.pdf?v=2')).toBe(true)
    expect(allows('User-agent: *\nDisallow: /*?', '/contact?ref=1')).toBe(false)
  })

  it('ignore les commentaires, les autres champs et une page HTML servie a la place', () => {
    expect(allows('# rien\nUser-agent: * # tous\nSitemap: https://exemple.fr/sitemap.xml\nDisallow: /x # non', '/x')).toBe(false)
    expect(allows('<!doctype html><html><body>Domaine parqué</body></html>', '/')).toBe(true)
  })
})
