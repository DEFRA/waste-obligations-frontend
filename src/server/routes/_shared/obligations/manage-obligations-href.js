import { config } from '#/config/config.js'
import { now } from '#/server/common/helpers/clock.js'
import { getLocale } from '#/server/common/helpers/i18n/get-locale.js'
import { appendLangQuery } from '#/server/common/helpers/i18n/locale-url.js'
import { withForwardedPrefix } from '#/server/common/helpers/proxy/forwarded-prefix.js'
import { packagingLink } from '#/server/common/helpers/packaging-link.js'

import {
  csoObligationsHomePath,
  csoPreviousYearPath,
  producerObligationsHomePath,
  producerPreviousYearPath
} from './obligations-paths.js'
import { isPreviousYear } from './selectable-years.js'

/**
 * Where a "back to your recycling obligations" link goes: this service's
 * Manage Obligations page for the year, in the user's language, when that page
 * is on, or its previous year page once the year's deadline has passed;
 * otherwise the packaging service's page (an absolute URL, so not prefixed).
 *
 * @param {object} request
 * @param {object} options
 * @param {'producer' | 'cso'} options.userType
 * @param {string} options.id  The organisation id (producer) or scheme id (cso).
 * @param {number | string} [options.year]
 * @returns {string}
 */
export function manageObligationsHref(request, { userType, id, year }) {
  if (!config.get('features.manageObligations')) {
    return packagingLink(
      config.get('eprPackaging.manageYourRecyclingObligationsUrl'),
      { locale: getLocale(request), year }
    )
  }

  const isCso = userType === 'cso'
  const homePath = isCso ? csoObligationsHomePath : producerObligationsHomePath
  const previousYearPath = isCso
    ? csoPreviousYearPath
    : producerPreviousYearPath
  const path = isPreviousYear(Number(year), now())
    ? previousYearPath(id, year)
    : homePath(id, year)

  return withForwardedPrefix(request, appendLangQuery(path, getLocale(request)))
}
