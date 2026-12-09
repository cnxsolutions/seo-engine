// ─────────────────────────────────────────────────────────────────────────────
// A page cut into sections — test fixture (SERP-5, SERP-6)
// SEO Engine - Post-generation pipeline
// ─────────────────────────────────────────────────────────────────────────────
//
// Shared by sections.test.ts, targeted-revision.test.ts and
// section-revision.test.ts. Each section carries a known number of words, so a
// test reads its lengths without counting. Not a test file, never imported by
// application code.

/** `count` distinct filler words, so that no two sections share a sentence. */
export function filler(count: number, seed: string): string {
  return Array.from({ length: count }, (_, index) => `${seed}${index}`).join(' ')
}

export const SECTIONED_FAQ = [
  { q: 'Intervenez-vous le dimanche ?', a: filler(45, 'dimanche') },
  { q: 'Le devis est-il gratuit ?', a: filler(30, 'devis') },
]

export const SECTIONED_HTML = [
  '<h1>Plombier à Troyes</h1>',
  `<p>${filler(50, 'intro')}</p>`,
  '<h2>Nos interventions</h2>',
  `<p>${filler(60, 'interventions')}</p>`,
  '<h3>Fuites d’eau</h3>',
  `<p>${filler(30, 'fuites')}</p>`,
  '<h3>Chauffe-eau</h3>',
  `<p>${filler(30, 'chauffe')}</p>`,
  '<h2>Tarifs</h2>',
  `<p>${filler(20, 'tarifs')}</p>`,
  '<h2>Zone couverte</h2>',
  `<p>${filler(45, 'zone')}</p>`,
  '<h2>Questions fréquentes</h2>',
  '<h3>Intervenez-vous le dimanche ?</h3>',
  `<p>${filler(45, 'dimanche')}</p>`,
  '<h3>Le devis est-il gratuit ?</h3>',
  `<p>${filler(30, 'devis')}</p>`,
  '<h2>Appelez-nous</h2>',
  `<p>${filler(15, 'cta')}</p>`,
].join('\n')
