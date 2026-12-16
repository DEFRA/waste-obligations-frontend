import { config } from '#/config/config.js'
import { packagingLink } from '#/server/common/helpers/packaging-link.js'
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
// Choose a year page. With the Manage Obligations page on, a year past its
// deadline goes to its previous year page.
function buildObligationsLink(request, { userType, id, year, isPageOn }) {
  if (year && isPageOn) {
    return manageObligationsHref(request, { userType, id, year })
  }

  const { home, chooseYear } = PATHS[userType]

  return withForwardedPrefix(request, year ? home(id, year) : chooseYear(id))
}

/**
 * The obligations button of a PRN or PERN page, for the CDP page and for the
 * Packaging one used while the CDP page is off.
 *
 * @param {object} request
 * @param {object} options
 * @param {'producer' | 'cso'} options.userType
 * @param {string} options.id  The organisation id (producer) or scheme id (cso).
 * @param {number} [options.year]  The obligation year the button is for.
 * @param {string} options.locale
 * @returns {object} The view model fields of the button.
 */
export function buildPrnObligationsLinks(
  request,
  { userType, id, year, locale }
) {
  const isPageOn = config.get('features.manageObligations')

  return {
    showObligationsLink: Boolean(year) && isPageOn,
    obligationsLink: buildObligationsLink(request, {
      userType,
      id,
      year,
      isPageOn
    }),
    obligationsLinkOnCdp: isPageOn,
    packagingObligationsLink: packagingLink(
      config.get('eprPackaging.manageYourRecyclingObligationsUrl'),
      { locale, year }
    )
  }
}
