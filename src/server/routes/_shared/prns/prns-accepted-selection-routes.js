import { now } from '#/server/common/helpers/clock.js'
import { getComplianceYear } from '#/server/common/helpers/compliance-year.js'
import { getLocale } from '#/server/common/helpers/i18n/get-locale.js'
import { manageObligationsHref } from '#/server/routes/_shared/obligations/manage-obligations-href.js'
import { countsTowardsMaterialName } from './prn-material-names.js'
import { csoPrnsPath, producerPrnsPath } from './prns-paths.js'
import { prnsCheckSelectionRouteOptions } from './prns-route-options.js'
import { withQuery } from '#/server/common/helpers/paths.js'
import { packagingPrnSearchUrl } from '#/server/common/helpers/packaging-prn-search-url.js'
import {
  pickListQuery,
  getAcceptedPrnsFromSession
} from './selected-prns-session.js'
import { groupPrnsByMaterial } from './view-models/group-prns-by-material.js'
import { formatTonnage } from './view-models/prn-row-fields.js'

const ACCEPTED_SELECTION_VIEW = '_shared/prns/views/prns-accepted-selection'

// The year the PRNs were accepted into, from the PRNs themselves, so the page
// shows it even when the list was opened without ?year. If they don't agree on
// one year, the list's ?year is used, then the current compliance year, so the
// obligations button always has a year to go to (MO-471 AC5).
function resolveAcceptedYear(prns, queryYear, at) {
  const years = new Set(
    prns.map((prn) => prn.acceptanceYear).filter(Number.isInteger)
  )

  if (years.size === 1) {
    return [...years][0]
  }

  return queryYear ?? getComplianceYear(at)
}

const PATHS = {
  producer: {
    list: producerPrnsPath
  },
  cso: { list: csoPrnsPath }
}

/**
 * Builds the GET route for the confirmation shown after PRNs are accepted in
 * bulk from the check-selection page.
 *
 * The accepted PRNs are read from the session once (see
 * selected-prns-session.js); with none there, e.g. on a refresh, the user is
 * sent to the PRNs list, keeping the list query the confirmation was reached
 * with.
 *
 * @param {object} options
 * @param {string} options.path
 * @param {'organisationId'|'schemeId'} options.paramKey
 * @param {'producer'|'cso'} options.userType
 * @param {Array} options.pre
 * @returns {object} the GET controller
 */
export function buildPrnsAcceptedSelectionRoute({
  path,
  paramKey,
  userType,
  pre
}) {
  const paths = PATHS[userType]

  return {
    method: 'GET',
    path,
    options: { ...prnsCheckSelectionRouteOptions, pre },
    handler(request, h) {
      const id = request.params[paramKey]
      const prns = getAcceptedPrnsFromSession(request, userType, id)

      if (prns.length === 0) {
        return h.redirect(
          withQuery(paths.list(id), pickListQuery(request.query))
        )
      }

      const year = resolveAcceptedYear(prns, request.query.year, now())
      const locale = getLocale(request)

      return h.view(ACCEPTED_SELECTION_VIEW, {
        [paramKey]: id,
        year,
        count: prns.length,
        materials: groupPrnsByMaterial(prns, locale).map((group) => ({
          material: group.material,
          // Undefined for a missing or unrecognised material, so the tile
          // leaves it out rather than showing a raw API value.
          label: countsTowardsMaterialName(locale, group.material),
          totalTonnage: group.totalTonnage,
          totalTonnageText: formatTonnage(group.totalTonnage)
        })),
        // Without the CDP obligations page this is the Azure one, for the year
        // accepted into.
        obligationsLink: manageObligationsHref(request, {
          userType,
          id,
          year
        }),
        prnSearchHref: packagingPrnSearchUrl(request, { year })
      })
    }
  }
}
