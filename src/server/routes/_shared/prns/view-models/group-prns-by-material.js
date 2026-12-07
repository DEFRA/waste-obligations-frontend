import { translate } from '#/server/common/helpers/i18n/translate.js'
import {
  countsTowardsMaterial,
  countsTowardsMaterialName
} from '#/server/routes/_shared/prns/prn-material-names.js'
import { PRN_MATERIAL_FILTER_OPTIONS } from '#/server/routes/_shared/prns/prns-sort-filter.js'
import { prnTonnage, roundTonnage } from './prn-row-fields.js'

// Material display order, as the list page's material filter.
const MATERIAL_OPTIONS = PRN_MATERIAL_FILTER_OPTIONS.filter(
  ({ value }) => value
)

function materialOrder(material) {
  const index = MATERIAL_OPTIONS.findIndex(({ value }) => value === material)

  return index === -1 ? MATERIAL_OPTIONS.length : index
}

function materialHeading(locale, material) {
  return (
    countsTowardsMaterialName(locale, material) ??
    (material || translate(locale, 'prns.list.notProvided'))
  )
}

/**
 * Group PRNs/PERNs by material, in material filter order with unknown
 * materials after known ones, alphabetically. Only `material` and `tonnage`
 * are read from each PRN.
 *
 * @param {Array} [prns]
 * @param {string} [locale]
 * @returns {Array<{ material: string, heading: string, totalTonnage: number, prns: Array }>}
 *   one group per material, with its PRNs in their given order
 */
export function groupPrnsByMaterial(prns = [], locale = 'en') {
  const groupsByMaterial = new Map()

  for (const prn of prns) {
    const material = countsTowardsMaterial(prn.material ?? '')

    if (!groupsByMaterial.has(material)) {
      groupsByMaterial.set(material, {
        material,
        heading: materialHeading(locale, material),
        totalTonnage: 0,
        prns: []
      })
    }

    const group = groupsByMaterial.get(material)

    group.prns.push(prn)
    group.totalTonnage = roundTonnage(group.totalTonnage + prnTonnage(prn))
  }

  return [...groupsByMaterial.values()].sort(
    (a, b) =>
      materialOrder(a.material) - materialOrder(b.material) ||
      a.heading.localeCompare(b.heading)
  )
}
