import { translate } from '#/server/common/helpers/i18n/translate.js'

// `materials.<key>` for each API material.
const MATERIAL_KEYS = new Map([
  ['Aluminium', 'aluminium'],
  ['Fibre', 'fibre'],
  ['Glass', 'glassOther'],
  ['GlassRemelt', 'glassRemelt'],
  ['Paper', 'paperBoardOrFibre'],
  ['Plastic', 'plastic'],
  ['Steel', 'steel'],
  ['Wood', 'wood']
])

const PAPER_AND_FIBRE_KEY = 'paperBoardOrFibre'

// Fibre-based composite counts towards paper, whatever variant name the API
// returns for either.
const PAPER_MATERIAL_PATTERN = /^(paper|fibre|fiber)/i

function materialName(locale, key) {
  return key ? translate(locale, `materials.${key}`) : undefined
}

/**
 * The material a PRN/PERN's material counts towards, as an API material name.
 *
 * @param {string} material
 */
export function countsTowardsMaterial(material) {
  return PAPER_MATERIAL_PATTERN.test(material) ? 'Paper' : material
}

/**
 * The name of a PRN/PERN's own material.
 *
 * @param {string} locale
 * @param {{ material?: string }} prn
 * @returns {string|undefined} undefined for a material with no name
 */
export function noteMaterialName(locale, { material }) {
  return materialName(locale, MATERIAL_KEYS.get(material))
}

/**
 * The name of the material a note counts towards, as used when accepting and in
 * the material filter. Paper and fibre share one name.
 *
 * @param {string} locale
 * @param {string} [material]
 * @returns {string|undefined} undefined for a material with no name
 */
export function countsTowardsMaterialName(locale, material) {
  const grouped = countsTowardsMaterial(material)

  return materialName(
    locale,
    grouped === 'Paper' ? PAPER_AND_FIBRE_KEY : MATERIAL_KEYS.get(grouped)
  )
}

/**
 * The material names the PRN/PERN page shows: the note's own in its details,
 * and what it counts towards in the accepted sentence. A material with no name
 * is shown as the API names it.
 *
 * @param {string} locale
 * @param {{ material?: string }} prn
 */
export function prnPageMaterialNames(locale, prn) {
  return {
    materialName: noteMaterialName(locale, prn) ?? prn.material,
    countsTowardsName:
      countsTowardsMaterialName(locale, prn.material) ?? prn.material
  }
}
