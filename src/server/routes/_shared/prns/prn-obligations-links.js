import { withForwardedPrefix } from '#/server/common/helpers/proxy/forwarded-prefix.js'
import { manageObligationsHref } from '#/server/routes/_shared/obligations/manage-obligations-href.js'
import {
  csoObligationsChooseYearPath,
  csoObligationsHomePath,
  producerObligationsChooseYearPath,
  producerObligationsHomePath
} from '#/server/routes/_shared/obligations/obligations-paths.js'

const PATHS = {
  producer: {
    home: producerObligationsHomePath,
    chooseYear: producerObligationsChooseYearPath
  },
  cso: {
    home: csoObligationsHomePath,
    chooseYear: csoObligationsChooseYearPath
  }
}

// With no year (a rejected PRN has none) the obligations button opens the
// Choose a year page. A year past its deadline goes to its previous year page.
function buildObligationsLink(request, { userType, id, year }) {
  if (year) {
    return manageObligationsHref(request, { userType, id, year })
  }

  const { home, chooseYear } = PATHS[userType]

  return withForwardedPrefix(request, year ? home(id, year) : chooseYear(id))
}

/**
 * The obligations button of a PRN or PERN page.
 *
 * @param {object} request
 * @param {object} options
 * @param {'producer' | 'cso'} options.userType
 * @param {string} options.id  The organisation id (producer) or scheme id (cso).
 * @param {number} [options.year]  The obligation year the button is for.
 * @returns {object} The view model fields of the button.
 */
export function buildPrnObligationsLinks(request, { userType, id, year }) {
  return {
    showObligationsLink: Boolean(year),
    obligationsLink: buildObligationsLink(request, { userType, id, year })
  }
}
