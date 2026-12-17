import { organisation } from '#/server/common/routes/middleware/organisation.js'
import { now } from '#/server/common/helpers/clock.js'
import { getLocale } from '#/server/common/helpers/i18n/get-locale.js'
import { pickLatestSubmittedDeclarationForYear } from '#/server/routes/_shared/compliance/compliance-declaration.js'
import { declarations } from '#/server/routes/_shared/compliance/_middlewares/declarations.js'
import { isPreviousYear } from '#/server/routes/_shared/obligations/selectable-years.js'

/**
 * Sends the user to the submitted certificate or statement of compliance when
 * they open the Manage Obligations page for a year whose deadline has passed
 * and which has one. A year with none, or one still open to manage, carries on
 * to the page.
 *
 * It loads the declarations itself, and only for a year whose deadline has
 * passed, so a year still open to manage costs no extra request. It runs before
 * the obligations are worked out, so none are for a year it redirects.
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
    method: async function redirectLockedDeclaration(request, h) {
      const { year } = request.query

      if (!isPreviousYear(year, now())) {
        return h.continue
      }

      // A locked year can redirect before the page reads. Check the organisation
      // first and reuse it if the page still needs to render.
      request.app.lockedYearOrganisation = await organisation.method(request)
      const declaration = pickLatestSubmittedDeclarationForYear(
        await declarations.method(request),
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

export const homeOrganisation = {
  assign: organisation.assign,
  method: (request) =>
    request.app.lockedYearOrganisation ?? organisation.method(request)
}
