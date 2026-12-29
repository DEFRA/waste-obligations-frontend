import { withForwardedPrefix } from '#/server/common/helpers/proxy/forwarded-prefix.js'
import { groupPrnsByMaterial } from './group-prns-by-material.js'
import {
  formatPrnIssuedAt,
  formatTonnage,
  prnDetailPath,
  prnIssuerName,
  prnTonnage
} from './prn-row-fields.js'

function buildRow({ prn, pathId, userType, locale, request, year }) {
  return {
    id: prn.id,
    number: prn.number,
    // The PRN pages keep the year the user chose; the PRN's own obligation
    // year is only a fallback when no year was chosen.
    href: withForwardedPrefix(
      request,
      prnDetailPath(userType, pathId, prn.id, year ?? prn.obligationYear)
    ),
    issuedAt: formatPrnIssuedAt(prn, locale),
    issuer: prnIssuerName(prn),
    tonnage: formatTonnage(prnTonnage(prn))
  }
}

/**
 * Build the view model for the "check your selection before accepting" page:
 * the selected PRNs/PERNs grouped into one table per material, each with its
 * total tonnage.
 *
 * @param {object} options
 * @param {Array} [options.prns]
 * @param {string} options.pathId
 * @param {'producer'|'cso'} options.userType
 * @param {string} [options.locale]
 * @param {object} [options.request]
 * @param {number} [options.year] the year the user chose; each row links to
 *   it, or to the PRN's own `prn.obligationYear` when no year was chosen
 */
export function buildCheckSelectedPrnsViewModel({
  prns = [],
  pathId,
  userType,
  locale = 'en',
  request,
  year
} = {}) {
  const groups = groupPrnsByMaterial(prns, locale).map(
    ({ prns: groupPrns, ...group }) => ({
      ...group,
      totalTonnageText: formatTonnage(group.totalTonnage),
      rows: groupPrns.map((prn) =>
        buildRow({ prn, pathId, userType, locale, request, year })
      )
    })
  )

  return { groups }
}
