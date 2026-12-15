import { now } from '#/server/common/helpers/clock.js'
import { getLocale } from '#/server/common/helpers/i18n/get-locale.js'
import { pickLatestSubmittedDeclarationForYear } from '#/server/routes/_shared/compliance/compliance-declaration.js'
import { isPreviousYear } from '#/server/routes/_shared/obligations/selectable-years.js'

/**
 * Sends the user to the submitted certificate or statement of compliance when
 * they open the Manage Obligations page for a year whose deadline has passed
 * and which has one. A year with none, or one still open to manage, carries on
 * to the page.
 *
 * Runs after the `declarations` pre handler, which loads them.
 *
 * @param {object} options
 * @param {string} options.paramKey  `'organisationId'` or `'schemeId'`.
 * @param {(id: string, locale: string, declarationId: string) => string} options.declarationViewUrl
 */
export function buildLockedYearDeclarationRedirect({
  paramKey,
  declarationViewUrl
}) {
  return {
    method(request, h) {
      const { year } = request.query

      if (!isPreviousYear(year, now())) {
        return h.continue
      }

      const declaration = pickLatestSubmittedDeclarationForYear(
        request.pre.declarations,
        year
      )

      if (!declaration) {
        return h.continue
      }

      return h
        .redirect(
          declarationViewUrl(
            request.params[paramKey],
            getLocale(request),
            declaration.id
          )
        )
        .takeover()
    }
  }
}
