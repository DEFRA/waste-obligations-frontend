import { now } from '#/server/common/helpers/clock.js'
import { getComplianceYear } from '#/server/common/helpers/compliance-year.js'
import { getLocale } from '#/server/common/helpers/i18n/get-locale.js'
import { packagingPrnSearchUrl } from '#/server/common/helpers/packaging-prn-search-url.js'
import { withForwardedPrefix } from '#/server/common/helpers/proxy/forwarded-prefix.js'
import { renderValidationFailAction } from '#/server/common/helpers/validation-fail-action.js'
import { pickLatestSubmittedDeclarationForYear } from '#/server/routes/_shared/compliance/compliance-declaration.js'
import {
  buildChooseYearHref,
  buildDownloadPrnsPath
} from './_middlewares/page-links.js'
import { chosenYearSessionKey } from './choose-year-routes.js'
import { obligationsYearQuerySchema } from './schema.js'
import { isPreviousYear } from './selectable-years.js'

const PREVIOUS_YEAR_VIEW = '_shared/obligations/views/previous-year'

/**
 * Builds the GET route for the page of a previous year: one whose 31 January
 * deadline has passed, so it can no longer be managed. It links to the
 * certificate or statement of compliance the organisation submitted, to the
 * PRN and PERN search and to a download of the year's PRNs and PERNs. With no
 * submitted certificate or statement the first link is left out.
 *
 * A year that is not a previous year goes to its obligations page.
 *
 * @param {object} options
 * @param {string} options.path
 * @param {'organisationId'|'schemeId'} options.paramKey
 * @param {object} options.paramsSchema
 * @param {Array} options.pre  Must assign `organisation` and `declarations`.
 * @param {boolean} options.isProducer
 * @param {(id: string, year: number) => string} options.obligationsPath
 * @param {(id: string, locale: string, declarationId: string) => string} options.declarationViewUrl
 * @returns {object} The route.
 */
export function buildPreviousYearRoute({
  path,
  paramKey,
  paramsSchema,
  pre,
  isProducer,
  obligationsPath,
  declarationViewUrl
}) {
  return {
    method: 'GET',
    path,
    options: {
      validate: {
        params: paramsSchema,
        query: obligationsYearQuerySchema,
        failAction: renderValidationFailAction
      },
      pre
    },
    handler(request, h) {
      const id = request.params[paramKey]
      const { year } = request.query
      const declaration = pickLatestSubmittedDeclarationForYear(
        request.pre.declarations,
        year
      )

      const date = now()

      if (!isPreviousYear(year, date)) {
        return h.redirect(obligationsPath(id, year))
      }

      // However the page was reached, Back shows nothing selected.
      request.yar.set(chosenYearSessionKey(paramKey, id), null)

      const locale = getLocale(request)

      return h.view(PREVIOUS_YEAR_VIEW, {
        year,
        isProducer,
        backLink: buildChooseYearHref(request, { isProducer, pathId: id }),
        // The current compliance year is after the year asked for, and that
        // year has a submitted certificate or statement.
        prevYearCsocSubmitted:
          getComplianceYear(date) > year && Boolean(declaration),
        declarationHref: declaration
          ? withForwardedPrefix(
              request,
              declarationViewUrl(id, locale, declaration.id)
            )
          : undefined,
        prnSearchHref: packagingPrnSearchUrl(request),
        downloadPrnsHref: buildDownloadPrnsPath(request, {
          isProducer,
          pathId: id,
          obligationYear: year
        })
      })
    }
  }
}
