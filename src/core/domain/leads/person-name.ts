// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — a competitor's sign that is a person's name is not shown
// docs/cadrage-leads.md § P9, rule A8 (P9b)
// ─────────────────────────────────────────────────────────────────────────────
//
// « Marie Dupont, expert-comptable » is a person: the audit then says « le
// premier », without a name nor a link. A first name anywhere in the sign is
// enough: hiding a firm for nothing costs a name, showing a person costs more.
// A family name alone (« Cabinet Dupont ») is a sign like any other.
//
// The most common first names of adults in France, without those a sign uses for
// something else (France, Marine, Rose, Victoire…).

import { normalizeForMatch } from '@/src/core/domain/text/text-utils'

const FIRST_NAMES = new Set(
  (
    'adele adeline adrien agathe agnes ahmed alain alban albert alex alexandra alexandre alexia alexis alfred ali alice aline alix amandine ambre amelie amina amine anais andre andrea angelique anita anna anne annick annie anthony antoine antonio arlette armand arnaud arthur astrid aude audrey aurelie aurelien axel aymeric ' +
    'baptiste barbara bastien beatrice benedicte benjamin benoit bernadette bernard bertrand boris brice brigitte bruno ' +
    'camille carine carla carole caroline catherine cathy cecile cedric celine chantal charlene charles charlotte chloe christelle christian christiane christine christophe claire clara claude claudette claudine clement colette coralie corentin corinne cyril cyrille ' +
    'damien daniel daniele danielle david deborah delphine denis denise didier dimitri dominique dorothee dylan ' +
    'edith edouard eliane elisabeth elise elodie elsa emilie emma emmanuel emmanuelle eric erwan estelle etienne eugenie eva eve evelyne ' +
    'fabien fabienne fabrice farid fatima fernand flavie florence florent florian francis franck francois francoise frederic frederique ' +
    'gabriel gael gaelle gaetan genevieve geoffrey georges gerald geraldine gerard ghislaine gilbert gilles ginette giselle gregory guillaume gustave guy gwenaelle ' +
    'hakim hamid hassan helene henri herve hubert hugo hugues ' +
    'ibrahim ines irene isabelle ' +
    'jacqueline jacques jean jeanne jeannine jennifer jeremie jeremy jerome jessica joel joelle johan johanna jonathan jordan jose joseph josette josiane julia julie julien juliette justine ' +
    'karim karine katia kevin khalid ' +
    'laetitia laura laure laurence laurent laurie lea leila leo leon liliane lionel lise loic louis louise luc lucas lucie lucien lucienne ludivine ludovic lydia lydie ' +
    'madeleine magali manon manuel marc marcel margaux margot marguerite maria marianne marie marion marlene martin martine maryline maryse mathieu mathilde matthieu maud maurice max maxence maxime mehdi melanie melissa michael michel michele micheline michelle mickael mireille mohamed monique morgane murielle mustapha myriam ' +
    'nabil nadege nadia nadine natacha nathalie nicolas nicole noel noemie noemi nora ' +
    'odette odile olivier ophelie oscar ' +
    'pascal pascale patrice patricia patrick paul paule paulette pauline philippe pierre pierrick pierrette ' +
    'quentin rachel rachid raphael raymond raymonde regine regis remi remy renaud rene renee richard robert robin rodolphe roger roland romain romane ronan ' +
    'sabine sabrina said salome samia samir samuel sandra sandrine sarah sebastien serge severine simon simone sofia solange solene sonia sophie stephane stephanie suzanne sylvain sylvie ' +
    'tanguy theo therese thibault thibaut thierry thomas tiffany timothee tristan ' +
    'ugo valentin valentine valerie vanessa veronique vincent virginie viviane william xavier yann yannick yasmine yoann yohan youssef yves yvette yvon yvonne zoe'
  ).split(' '),
)

/** « Saint-Martin » is a town, a street or a church. */
const SAINT = new Set(['saint', 'sainte', 'st', 'ste'])

/** The sign as it may be shown; null when it is, or may be, a person's name. */
export function publicName(sign: string): string | null {
  const words = normalizeForMatch(sign).split(' ')
  return words.some((word, at) => FIRST_NAMES.has(word) && !SAINT.has(words[at - 1])) ? null : sign
}
