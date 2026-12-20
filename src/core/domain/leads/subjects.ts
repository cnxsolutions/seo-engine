// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — three pages we would write for a prospect
// docs/cadrage-leads.md AUD-2, decision 11 (P4)
// ─────────────────────────────────────────────────────────────────────────────
//
// Fixed templates per trade, filled with the company's town: no AI, so nothing
// invented (decision 11). A trade is found by the prefix of its NAF code
// (`43.22A` → plumbing); the longest prefix wins, and an activity no template
// knows gets subjects that fit any local business.
//
// The town comes from Sirene in capitals and without accents (`SAINT-ANDRE-LES-
// VERGERS`): it is written back in title case, with the article French puts in
// front of it — « au Mans », « aux Ulis », « à La Rochelle ».
//
// Pure: no network, no database.

interface Trade {
  /** NAF prefixes (`43.22`, `56.1`): the longest one that matches decides. */
  prefixes: readonly string[]
  /** `at` is « à Troyes », « au Mans », or « dans votre secteur » without a town. */
  subjects: (at: string) => [string, string, string]
}

const TRADES: readonly Trade[] = [
  // ── BTP and renovation (R2b) ──
  {
    prefixes: ['43.22'],
    subjects: (at) => [
      `Plombier ${at} : dépannage rapide et devis gratuit`,
      `Remplacer son chauffe-eau ${at} : prix, délais et aides`,
      `Fuite d’eau ${at} : les bons réflexes avant l’arrivée du plombier`,
    ],
  },
  {
    prefixes: ['43.21'],
    subjects: (at) => [
      `Électricien ${at} : dépannage, installation et mise aux normes`,
      `Rénovation électrique ${at} : étapes, durée et budget`,
      `Installer une borne de recharge ${at} : ce qu’il faut savoir`,
    ],
  },
  {
    prefixes: ['43.29'],
    subjects: (at) => [
      `Isolation ${at} : murs, combles et planchers`,
      `Isoler ses combles ${at} : techniques, prix au m² et aides`,
      `Rénovation énergétique ${at} : par où commencer ?`,
    ],
  },
  {
    prefixes: ['43.31', '43.39'],
    subjects: (at) => [
      `Plâtrier plaquiste ${at} : cloisons, doublages et faux plafonds`,
      `Aménager ses combles ${at} : les étapes du chantier`,
      `Finitions intérieures ${at} : enduits, joints et bandes`,
    ],
  },
  {
    prefixes: ['43.32'],
    subjects: (at) => [
      `Menuisier ${at} : fenêtres, portes et placards sur mesure`,
      `Changer ses fenêtres ${at} : PVC, aluminium ou bois ?`,
      `Dressing sur mesure ${at} : de la prise de cotes à la pose`,
    ],
  },
  {
    prefixes: ['43.33'],
    subjects: (at) => [
      `Carreleur ${at} : sols et murs, intérieur et extérieur`,
      `Rénover sa salle de bains ${at} : étapes et budget`,
      `Carrelage ou parquet ${at} : que choisir pour quelle pièce ?`,
    ],
  },
  {
    prefixes: ['43.34'],
    subjects: (at) => [
      `Peintre en bâtiment ${at} : intérieur, extérieur et façades`,
      `Ravalement de façade ${at} : prix au m² et démarches`,
      `Repeindre un appartement ${at} : délais et devis`,
    ],
  },
  {
    prefixes: ['43.91'],
    subjects: (at) => [
      `Couvreur ${at} : réparation et réfection de toiture`,
      `Fuite de toiture ${at} : que faire en urgence ?`,
      `Démoussage de toiture ${at} : quand le faire et à quel prix ?`,
    ],
  },
  {
    prefixes: ['43.1'],
    subjects: (at) => [
      `Terrassement ${at} : préparation de terrain et raccordements`,
      `Démolition ${at} : démarches, déchets et délais`,
      `Assainissement individuel ${at} : installation et mise aux normes`,
    ],
  },
  {
    prefixes: ['43.99', '41.20'],
    subjects: (at) => [
      `Maçon ${at} : construction, extension et rénovation`,
      `Construire une extension ${at} : démarches et budget`,
      `Terrasse ou dalle béton ${at} : étapes et prix`,
    ],
  },
  {
    prefixes: ['41', '42', '43'],
    subjects: (at) => [
      `Entreprise du bâtiment ${at} : nos chantiers et nos savoir-faire`,
      `Rénovation ${at} : devis, délais et garanties`,
      `Préparer ses travaux ${at} : les questions à poser avant de signer`,
    ],
  },
  {
    prefixes: ['71.11'],
    subjects: (at) => [
      `Architecte ${at} : construction, extension et rénovation`,
      `Permis de construire ${at} : quand faut-il un architecte ?`,
      `Agrandir sa maison ${at} : les étapes avec un architecte`,
    ],
  },
  {
    prefixes: ['81.30'],
    subjects: (at) => [
      `Paysagiste ${at} : création et entretien de jardins`,
      `Aménager son jardin ${at} : idées, étapes et budget`,
      `Entretien de jardin ${at} : contrat à l’année ou ponctuel ?`,
    ],
  },
  // ── Services ──
  {
    prefixes: ['81.2'],
    subjects: (at) => [
      `Entreprise de nettoyage ${at} : bureaux, commerces et copropriétés`,
      `Nettoyage de fin de chantier ${at} : ce qui est compris`,
      `Contrat d’entretien de locaux ${at} : fréquence et tarifs`,
    ],
  },
  {
    prefixes: ['45.2'],
    subjects: (at) => [
      `Garage automobile ${at} : entretien et réparation toutes marques`,
      `Révision de voiture ${at} : prix, durée et ce qui est vérifié`,
      `Préparer le contrôle technique ${at} : les points à vérifier`,
    ],
  },
  {
    prefixes: ['49.32'],
    subjects: (at) => [
      `Taxi ${at} : réservation et tarifs`,
      `Taxi conventionné ${at} : transport médical pris en charge`,
      `Transfert vers la gare et l’aéroport ${at}`,
    ],
  },
  {
    prefixes: ['49.42'],
    subjects: (at) => [
      `Déménageur ${at} : formules et devis`,
      `Préparer son déménagement ${at} : le calendrier semaine par semaine`,
      `Garde-meubles ${at} : durée, volume et tarifs`,
    ],
  },
  {
    prefixes: ['96.02A'],
    subjects: (at) => [
      `Coiffeur ${at} : prestations et tarifs`,
      `Coloration ${at} : quelle technique pour quel résultat ?`,
      `Coiffure de mariage ${at} : essai et jour J`,
    ],
  },
  {
    prefixes: ['96.02B', '96.04'],
    subjects: (at) => [
      `Institut de beauté ${at} : soins et tarifs`,
      `Soin du visage ${at} : lequel choisir pour sa peau ?`,
      `Offrir un soin ${at} : nos cartes cadeaux`,
    ],
  },
  {
    prefixes: ['69.20'],
    subjects: (at) => [
      `Expert-comptable ${at} : création d’entreprise et suivi`,
      `Choisir son statut juridique ${at} : les questions à se poser`,
      `Comptabilité des artisans et commerçants ${at}`,
    ],
  },
  {
    prefixes: ['69.10'],
    subjects: (at) => [
      `Avocat ${at} : domaines d’intervention et honoraires`,
      `Préparer un premier rendez-vous avec un avocat ${at}`,
      `Les délais d’une procédure ${at} : ce qu’il faut savoir`,
    ],
  },
  {
    prefixes: ['68.31'],
    subjects: (at) => [
      `Agence immobilière ${at} : vendre, acheter, louer`,
      `Estimer son bien ${at} : prix au m² et méthode`,
      `Vendre sa maison ${at} : les étapes, du mandat à l’acte`,
    ],
  },
  {
    prefixes: ['62'],
    subjects: (at) => [
      `Services informatiques ${at} : développement et maintenance`,
      `Logiciel sur mesure ${at} : comment se déroule un projet`,
      `Infogérance ${at} : ce que comprend un contrat`,
    ],
  },
  {
    prefixes: ['70.22'],
    subjects: (at) => [
      `Conseil aux entreprises ${at} : nos domaines d’intervention`,
      `Accompagner la croissance d’une PME ${at} : notre méthode`,
      `Un premier diagnostic ${at} : ce que nous regardons`,
    ],
  },
  // ── Food and hospitality ──
  {
    prefixes: ['56.10'],
    subjects: (at) => [
      `Restaurant ${at} : la carte, les horaires et la réservation`,
      `Privatiser un restaurant ${at} pour un événement`,
      `Déjeuner ${at} : notre formule du midi`,
    ],
  },
  {
    prefixes: ['56.21', '56.29'],
    subjects: (at) => [
      `Traiteur ${at} : mariages, séminaires et repas de famille`,
      `Organiser un buffet ${at} : quantités, menus et budget`,
      `Plateaux-repas pour entreprises ${at}`,
    ],
  },
  {
    prefixes: ['10.71'],
    subjects: (at) => [
      `Boulangerie pâtisserie ${at} : pains, viennoiseries et gâteaux`,
      `Commander un gâteau d’anniversaire ${at}`,
      `Nos pains spéciaux ${at} : farines, levain et cuisson`,
    ],
  },
  {
    prefixes: ['55'],
    subjects: (at) => [
      `Hébergement ${at} : chambres, tarifs et réservation`,
      `Que faire ${at} : nos idées de visites et de sorties`,
      `Séjour d’affaires ${at} : nos services`,
    ],
  },
  {
    prefixes: ['47'],
    subjects: (at) => [
      `Votre boutique ${at} : horaires, accès et services`,
      `Nos produits phares, disponibles ${at}`,
      `Commander et retirer en magasin ${at}`,
    ],
  },
]

/** For an activity no template knows: what any local business needs first. */
const ANY_BUSINESS = (at: string): [string, string, string] => [
  `Vos services ${at} : la page que vos futurs clients cherchent`,
  `Pourquoi nous choisir ${at} : vos réalisations et vos avis`,
  `Les questions de vos clients ${at}, et vos réponses`,
]

/** Three page titles for a company, from its NAF code and its town. */
export function pageSubjects(activity: string | null, town: string | null): [string, string, string] {
  const at = atTown(town)
  const code = (activity ?? '').toUpperCase()
  let best: Trade | null = null
  let bestLength = 0
  for (const trade of TRADES) {
    for (const prefix of trade.prefixes) {
      if (code.startsWith(prefix) && prefix.length > bestLength) {
        best = trade
        bestLength = prefix.length
      }
    }
  }
  return best ? best.subjects(at) : ANY_BUSINESS(at)
}

// ─── The town ────────────────────────────────────────────────────────────────

const LOWER_WORDS = new Set(['le', 'la', 'les', 'lès', 'de', 'du', 'des', 'sur', 'sous', 'en', 'et', 'aux', 'au'])
/** Sirene's arrondissement and postal suffixes: `PARIS 15`, `LYON 3EME`, `TROYES CEDEX`. */
const TOWN_SUFFIX = /\s+(?:\d+(?:E|ER|EME)?|CEDEX(?:\s+\d+)?)$/i

/** `SAINT-ANDRE-LES-VERGERS` → `Saint-Andre-les-Vergers`; null without a town. */
export function townLabel(town: string | null): string | null {
  const raw = (town ?? '').trim().replace(TOWN_SUFFIX, '').replace(TOWN_SUFFIX, '').trim()
  if (!raw) return null
  let index = 0
  return raw.toLowerCase().replace(/[\p{L}]+/gu, (word, offset: number, whole: string) => {
    const first = index++ === 0
    const elided = whole[offset + word.length] === '\'' || whole[offset + word.length] === '’'
    if (!first && (LOWER_WORDS.has(word) || (elided && (word === 'd' || word === 'l')))) return word
    return word.charAt(0).toUpperCase() + word.slice(1)
  })
}

/** « à Troyes », « au Mans », « aux Ulis », « à La Rochelle »; « dans votre secteur » without a town. */
export function atTown(town: string | null): string {
  const label = townLabel(town)
  if (!label) return 'dans votre secteur'
  if (/^Le /.test(label)) return `au ${label.slice(3)}`
  if (/^Les /.test(label)) return `aux ${label.slice(4)}`
  return `à ${label}`
}
