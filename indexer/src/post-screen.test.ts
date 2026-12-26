import { describe, expect, it } from 'vitest'
import { ADD_A_POST, addPostScreen, isPostDraft, LEARN_MORE, NO_BUTTON_YET, OPEN_BUTTON_FIELDS, postsScreen, readPost, SEND } from './post-screen.ts'

const LINK = 'https://exemple.test/depannage'

describe('ce que le moteur peut envoyer', () => {
  it('un texte et un lien', () => {
    expect(isPostDraft({ text: 'Un chauffe-eau en panne ?\n\nOn passe.', link: LINK })).toBe(true)
    expect(isPostDraft({ text: 'x'.repeat(1500), link: 'http://exemple.test' })).toBe(true)
  })

  it.each([
    ['rien', { text: ' ', link: LINK }], ['trop long pour Google', { text: 'x'.repeat(1501), link: LINK }], ['sans lien', { text: 'x' }],
    ['un lien qui n’en est pas un', { text: 'x', link: 'javascript:alert(1)' }], ['un lien coupé', { text: 'x', link: 'https://exemple.test/a b' }], ['autre chose', null],
  ])('jamais %s', (_what, draft) => expect(isPostDraft(draft)).toBe(false))
})

it('les adresses des deux écrans', () => {
  expect(postsScreen('42')).toBe('https://www.google.com/local/business/42/promote/updates?hl=fr')
  expect(addPostScreen('42')).toBe('https://www.google.com/local/business/42/promote/updates/add?hl=fr')
})

describe('les mots de Google', () => {
  it('se reconnaissent, et le bouton d’envoi ne se confond avec aucun autre', () => {
    expect(ADD_A_POST.test('Vos posts\nAjouter un post')).toBe(true)
    expect(OPEN_BUTTON_FIELDS.test('Ajouter des champs pour créer des liens')).toBe(true)
    expect(NO_BUTTON_YET.test('Aucun')).toBe(true)
    expect(LEARN_MORE.test('En savoir plus')).toBe(true)
    expect(SEND.test('Post')).toBe(true)
    for (const other of ['Ajouter un post', 'Programmer ce post', 'Programmer la publication', 'Posts']) expect(SEND.test(other)).toBe(false)
  })
})

describe('un post de la liste', () => {
  const block = (around: string, name = 'accounts/-/locations/1/localPosts/1000000000000000011') => readPost({ name, text: ' Nos conseils. ', around })

  it('son numéro, son texte, et ce que Google en a fait', () => {
    expect(block('En savoir plus')).toEqual({ id: '1000000000000000011', text: 'Nos conseils.', state: 'online' })
    expect(block('En attente d’examen')?.state).toBe('pending')
    expect(block('Refusé : consultez nos règles')?.state).toBe('refused')
  })

  it('rien sans numéro ni texte', () => {
    expect(block('', 'accounts/-/locations/1')).toBeNull()
    expect(readPost({ name: 'x/localPosts/1', text: ' ', around: '' })).toBeNull()
  })
})
