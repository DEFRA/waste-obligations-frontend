import { now } from '#/server/common/helpers/clock.js'
import { getLocale } from '#/server/common/helpers/i18n/get-locale.js'
import { appendLangQuery } from '#/server/common/helpers/i18n/locale-url.js'
import { isPreviousYear } from '#/server/routes/_shared/obligations/selectable-years.js'

/**
 * Sends the user to the previous year page when they open a page that manages
 * a year whose deadline has passed. A year still open to manage carries on.
 *
 * Runs before the pre handlers that load data, so no data is requested for a
 * year the page will not show.
 *
 * @param {object} options
 * @param {string} options.paramKey  `'organisationId'` or `'schemeId'`.
 * @param {(id: string, year: number) => string} options.previousYearPath
 */
export function buildLockedYearPreviousYearRedirect({
  paramKey,
  previousYearPath
}) {
  return {
    method: function redirectLockedMaterial(request, h) {
      const { year } = request.query

      if (!isPreviousYear(year, now())) {
        return h.continue
      }

      const path = previousYearPath(request.params[paramKey], year)

      return h.redirect(appendLangQuery(path, getLocale(request))).takeover()
    }
  }
}
