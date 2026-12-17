import { now } from '#/server/common/helpers/clock.js'
import { getComplianceYear } from '#/server/common/helpers/compliance-year.js'
import { getLocale } from '#/server/common/helpers/i18n/get-locale.js'
import { packagingPrnSearchUrl } from '#/server/common/helpers/packaging-prn-search-url.js'
import { withForwardedPrefix } from '#/server/common/helpers/proxy/forwarded-prefix.js'
import { renderValidationFailAction } from '#/server/common/helpers/validation-fail-action.js'
import { pickLatestSubmittedDeclarationForYear } from '#/server/routes/_shared/compliance/compliance-declaration.js'
import {
  getRegulatorDetails,
  regulatorCountryFor
} from '#/server/routes/_shared/compliance/regulator.js'
import {
  buildChooseYearHref,
  buildDownloadPrnsPath
} from './_middlewares/page-links.js'
import { chosenYearSessionKey } from './choose-year-routes.js'
import { obligationsYearQuerySchema } from './schema.js'

const PREVIOUS_YEAR_VIEW = '_shared/obligations/views/previous-year'

/**
 * Renders the previous year page for a year.
 *
 * @param {object} request  Route `pre` must have assigned `organisation` when
 *   it is needed to name the regulator.
 * @param {object} h
 * @param {object} options
 * @param {'organisationId'|'schemeId'} options.paramKey
 * @param {boolean} options.isProducer
 * @param {number} options.year
 * @param {Array} options.declarations  The year's certificates or statements.
 * @param {(id: string, locale: string, declarationId: string) => string} [options.declarationViewUrl]
 *   Needed when there are declarations to link to.
 * @param {string} options.downloadPrnsHref  The CSV download of the year's PRNs and PERNs.
 * @param {boolean} [options.notSubmittedInService]  True when certificates and
 *   statements for the year were not submitted in this service.
 * @returns {object} The view response.
 */
export function renderPreviousYearPage(
  request,
  h,
  {
    paramKey,
    isProducer,
    year,
    declarations,
    declarationViewUrl,
    downloadPrnsHref,
    notSubmittedInService = false
  }
) {
  const id = request.params[paramKey]
  const declaration = pickLatestSubmittedDeclarationForYear(declarations, year)

  const date = now()

  // However the page was reached, Back shows nothing selected.
  request.yar.set(chosenYearSessionKey(paramKey, id), null)

  const locale = getLocale(request)

  return h.view(PREVIOUS_YEAR_VIEW, {
    year,
    isProducer,
    backLink: buildChooseYearHref(request, { isProducer, pathId: id }),
    regulatorEmail: getRegulatorDetails(
      regulatorCountryFor(isProducer, request, request.pre.organisation),
      locale
    ).email,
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
    downloadPrnsHref,
    notSubmittedInService
  })
}

/**
 * Builds the GET route for the page of a previous year: one whose 31 January
 * deadline has passed, so it can no longer be managed. It links to the
 * certificate or statement of compliance the organisation submitted, to the
 * PRN and PERN search and to a download of the year's PRNs and PERNs. With no
 * submitted certificate or statement (none sent, or cancelled) the first link
 * is left out, and the page says why and how to contact the regulator.
 *
 * @param {object} options
 * @param {string} options.path
 * @param {'organisationId'|'schemeId'} options.paramKey
 * @param {object} options.paramsSchema
 * @param {Array} options.pre  Must assign `declarations`, then `organisation`
 *   when it is needed to name the regulator, and turn away a year that is not a
 *   previous year.
 * @param {boolean} options.isProducer
 * @param {(id: string, locale: string, declarationId: string) => string} options.declarationViewUrl
 * @returns {object} The route.
 */
export function buildPreviousYearRoute({
  path,
  paramKey,
  paramsSchema,
  pre,
  isProducer,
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

      return renderPreviousYearPage(request, h, {
        paramKey,
        isProducer,
        year,
        declarations: request.pre.declarations,
        declarationViewUrl,
        downloadPrnsHref: buildDownloadPrnsPath(request, {
          isProducer,
          pathId: id,
          obligationYear: year
        })
      })
    }
  }
}
