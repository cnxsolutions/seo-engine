// ─────────────────────────────────────────────────────────────────────────────
// screen — ce que disent les ecrans de Search Console, en francais et en anglais
//
// Les textes « Indexing requested » et la 404 sont ceux de l'essai du 05/12.
// ─────────────────────────────────────────────────────────────────────────────

import { describe, expect, it } from 'vitest'
import { REQUEST_BUTTON, classifyDialog, classifyDialogs, classifyScreenWithoutButton, excerpt, isInspectionLink, isSignInPage } from './screen.ts'

const REQUESTED_DIALOG =
  'check_circle\nIndexing requested\nURL was added to a priority crawl queue. Submitting a page multiple times will not change its queue position or priority. Find out more.\nDismiss'

describe('classifyDialog', () => {
  it('« Indexing requested » de l essai du 05/12', () => {
    expect(classifyDialog(REQUESTED_DIALOG)).toEqual({
      outcome: 'requested',
      detail: 'Indexing requested URL was added to a priority crawl queue. Submitting a page multiple times will not change its queue position or priority. Find out more. Dismiss',
    })
  })

  it('la meme reponse en francais', () => {
    expect(classifyDialog('Indexation demandée\nL’URL a été ajoutée à une file d’attente d’exploration prioritaire.')?.outcome).toBe('requested')
  })

  it('quota epuise, en anglais et en francais', () => {
    expect(classifyDialog('Quota exceeded\nSorry, we could not process this request because you have exceeded your daily quota.')?.outcome).toBe('quota')
    expect(classifyDialog('Quota dépassé\nVotre quota quotidien de demandes est épuisé.')?.outcome).toBe('quota')
  })

  it('pendant le test de l URL en ligne : pas encore de reponse', () => {
    expect(classifyDialog('Testing if live URL can be indexed\nThis might take a minute or two')).toBeNull()
    expect(classifyDialog('Test de l’URL publiée en vue de son indexation')).toBeNull()
    expect(classifyDialog('')).toBeNull()
  })

  // Vu le 26/12 sur une page en 404 et sur un panier en noindex : cinq minutes d'attente pour rien.
  it('la demande refusee par Google : la page n est pas en etat, pas un echec technique', () => {
    expect(classifyDialog('error\nIndexing request rejected\nDuring live testing, indexing issues were detected with the URL\nDismiss\nView live test')).toEqual({
      outcome: 'not_offered',
      detail: 'error Indexing request rejected During live testing, indexing issues were detected with the URL Dismiss View live test',
    })
    expect(classifyDialog('Demande d’indexation refusée')?.outcome).toBe('not_offered')
  })

  it('une verification de securite l emporte sur tout', () => {
    expect(classifyDialog('Indexing requested\nunusual traffic from your computer network')?.outcome).toBe('challenge')
  })
})

describe('classifyDialogs', () => {
  // Le menu lateral de Search Console est un dialogue toujours visible (vu le 05/12 sur le VPS).
  const SIDE_MENU = 'home\nOverview\nlightbulb_2\nInsights\nPerformance\nsearch\nURL inspection\nIndexing\nPages\nSitemaps\nRemovals'

  it('lit la reponse de Google dans son propre dialogue, pas dans le menu', () => {
    expect(classifyDialogs([SIDE_MENU, REQUESTED_DIALOG])).toMatchObject({
      outcome: 'requested',
      detail: expect.stringMatching(/^Indexing requested URL was added/),
    })
  })

  it('le menu seul, pendant le test de l URL : pas encore de reponse', () => {
    expect(classifyDialogs([SIDE_MENU])).toBeNull()
    expect(classifyDialogs([SIDE_MENU, 'Testing if live URL can be indexed'])).toBeNull()
  })

  it('une verification de securite, puis le quota, l emportent sur une demande', () => {
    expect(classifyDialogs([REQUESTED_DIALOG, 'Quota exceeded'])?.outcome).toBe('quota')
    expect(classifyDialogs(['Quota exceeded', 'Please verify it’s you'])?.outcome).toBe('challenge')
    expect(classifyDialogs([SIDE_MENU, 'Indexing request rejected'])?.outcome).toBe('not_offered')
  })
})

describe('classifyScreenWithoutButton', () => {
  it('la 404 de Google (lien perime) : pas proposee', () => {
    expect(classifyScreenWithoutButton('404. That’s an error.\n\nThe requested URL was not found on this server. That’s all we know.').outcome).toBe('not_offered')
  })

  it('une propriete que le compte ne peut pas ouvrir : pas proposee', () => {
    expect(classifyScreenWithoutButton('You don’t have access to property sc-domain:exemple.fr').outcome).toBe('not_offered')
    expect(classifyScreenWithoutButton('Vous n’avez pas accès à cette propriété').outcome).toBe('not_offered')
  })

  it('captcha ou verification d identite : arret', () => {
    expect(classifyScreenWithoutButton('Our systems have detected unusual traffic. Please solve this CAPTCHA.').outcome).toBe('challenge')
    expect(classifyScreenWithoutButton('Vérifiez qu’il s’agit bien de vous').outcome).toBe('challenge')
    expect(classifyScreenWithoutButton('Verify it’s you').outcome).toBe('challenge')
  })

  it('un ecran inconnu : echec technique, retente demain', () => {
    expect(classifyScreenWithoutButton('URL Inspection\nRetrieving data from Google Index').outcome).toBe('failed')
  })
})

describe('le bouton et les liens', () => {
  it('reconnait le bouton en francais et en anglais', () => {
    expect(REQUEST_BUTTON.test('REQUEST INDEXING')).toBe(true)
    expect(REQUEST_BUTTON.test('Demander une indexation')).toBe(true)
    expect(REQUEST_BUTTON.test('Demander l’indexation')).toBe(true)
    expect(REQUEST_BUTTON.test('TEST LIVE URL')).toBe(false)
  })

  it('n accepte que la page d inspection de Search Console', () => {
    expect(isInspectionLink('https://search.google.com/search-console/inspect?resource_id=sc-domain:cnx-solutions.fr&id=uWMKEbOv0m9Hq9xsmG6cxg')).toBe(true)
    expect(isInspectionLink('https://search.google.com.evil.test/search-console/inspect?x')).toBe(false)
    expect(isInspectionLink('https://exemple.fr/')).toBe(false)
    expect(isInspectionLink(42)).toBe(false)
  })

  it('reconnait la page de connexion Google', () => {
    expect(isSignInPage('https://accounts.google.com/v3/signin/identifier?continue=x')).toBe(true)
    expect(isSignInPage('https://search.google.com/search-console')).toBe(false)
    expect(isSignInPage('pas une adresse')).toBe(false)
  })

  it('l extrait retire les noms d icones et tient en 300 caracteres', () => {
    expect(excerpt('check_circle\nIndexing requested\n')).toBe('Indexing requested')
    expect(excerpt('x'.repeat(500))).toHaveLength(300)
  })
})
