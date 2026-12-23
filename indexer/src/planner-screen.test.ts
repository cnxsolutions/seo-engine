import { describe, expect, it } from 'vitest'
import {
  CSV_ITEM,
  DISCOVER_BUTTON,
  DOWNLOAD_BUTTON,
  GET_RESULTS_BUTTON,
  MAX_SEEDS,
  NO_IDEAS,
  RESULTS_READY,
  SEED_BOX_PLACEHOLDER,
  isSeedList,
  zoneIsFrance,
} from './planner-screen.ts'

describe('the labels the driver looks for, in French and English', () => {
  it('finds the buttons and texts seen in the M0 trial', () => {
    expect(DISCOVER_BUTTON.test('Trouver de nouveaux mots clés')).toBe(true)
    expect(DISCOVER_BUTTON.test('Discover new keywords')).toBe(true)
    expect(DISCOVER_BUTTON.test('Obtenir le volume de recherche et les prévisions')).toBe(false)
    expect(SEED_BOX_PLACEHOLDER.test('Essayez « livraison de fleurs » ou « cuir »')).toBe(true)
    expect(GET_RESULTS_BUTTON.test('Obtenir des résultats')).toBe(true)
    expect(RESULTS_READY.test('1 651 idées de mots clés disponibles')).toBe(true)
    expect(RESULTS_READY.test('1,651 keyword ideas available')).toBe(true)
    expect(DOWNLOAD_BUTTON.test('file_download')).toBe(true)
    expect(CSV_ITEM.test(' .csv ')).toBe(true)
    expect(CSV_ITEM.test('Google Sheets')).toBe(false)
    expect(NO_IDEAS.test('Aucune idée de mot clé trouvée')).toBe(true)
  })
})

describe('isSeedList', () => {
  it('takes 1 to 10 short keywords', () => {
    expect(isSeedList(['couvreur'])).toBe(true)
    expect(isSeedList(Array.from({ length: MAX_SEEDS }, (_, index) => `mot ${index}`))).toBe(true)
  })

  it('refuses anything else before Chrome opens', () => {
    expect(isSeedList([])).toBe(false)
    expect(isSeedList(Array.from({ length: MAX_SEEDS + 1 }, () => 'mot'))).toBe(false)
    expect(isSeedList(['  '])).toBe(false)
    expect(isSeedList(['x'.repeat(81)])).toBe(false)
    expect(isSeedList(['couvreur\ntroyes'])).toBe(false)
    expect(isSeedList('couvreur')).toBe(false)
    expect(isSeedList([42])).toBe(false)
  })
})

describe('zoneIsFrance', () => {
  it('accepts the location button on France alone', () => {
    expect(zoneIsFrance(['Français', 'location_on\nFrance', 'Google'])).toBe(true)
    expect(zoneIsFrance(['France'])).toBe(true)
  })

  it('refuses a town, several places, or no location at all', () => {
    expect(zoneIsFrance(['location_on\nTroyes'])).toBe(false)
    expect(zoneIsFrance(['location_on\nFrance, Belgique'])).toBe(false)
    expect(zoneIsFrance(['Français', 'Google'])).toBe(false)
  })
})
