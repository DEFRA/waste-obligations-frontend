import { complianceSchemeName } from '#/server/routes/_shared/compliance/compliance-scheme-name.js'
import { REGULATION_43_URL } from '#/config/constants.js'
import { getLocale } from '#/server/common/helpers/i18n/get-locale.js'
import { packagingLink } from '#/server/common/helpers/packaging-link.js'
import { resolveBackLinkHref } from '#/server/common/helpers/navigation/back-link.js'
import { withForwardedPrefix } from '#/server/common/helpers/proxy/forwarded-prefix.js'
import { getRegulatorDetails } from '#/server/routes/_shared/compliance/regulator.js'
import {
  csoChooseYearPrnPath,
  csoConfirmAcceptPrnPath,
  csoConfirmRejectPrnPath,
  csoPrnsPath
} from '#/server/routes/_shared/prns/prns-paths.js'
import { resolvePrnPageYears } from '#/server/routes/_shared/prns/resolve-prn-year.js'
import { digitsAsWords } from '#/server/routes/_shared/prns/digits-as-words.js'
import { isPrnStatusEditable } from '#/server/routes/_shared/prns/prn-status.js'
import {
  buildDecemberWasteFlash,
  hasAcceptanceYearChoice
} from '#/server/routes/_shared/prns/available-acceptance-years.js'
import { now } from '#/server/common/helpers/clock.js'
import {
  viewSingleSchemePrn,
  prnRouteOptions,
  canAcceptOrRejectPrns
} from '#/server/routes/_shared/prns/prns-route-options.js'
import * as complianceMiddlewares from '#/server/routes/_shared/compliance/_middlewares/index.js'
import * as csoPrnMiddlewares from '#/server/routes/cso/_middlewares/index.js'
import {
  csoObligationsChooseYearPath,
  csoObligationsHomePath
} from '#/server/routes/_shared/obligations/obligations-paths.js'
import { config } from '#/config/config.js'

export const prnSingleController = {
  method: 'GET',
  path: '/cso/{schemeId}/prns/{prnId}',
  options: {
    ...prnRouteOptions,
    pre: viewSingleSchemePrn(
      complianceMiddlewares.organisation,
      csoPrnMiddlewares.prn
    )
  },
  async handler(request, h) {
    const { schemeId } = request.params
    const { prn } = request.pre
    const queryYear = request.query.year
    const {
      year,
      chosenYear,
      obligationsYear,
      isAcceptanceConfirmation,
      isRejectionConfirmation
    } = resolvePrnPageYears(request.query, prn)
    const locale = getLocale(request)

    const regulator = getRegulatorDetails(
      request.pre?.organisation?.businessCountry,
      locale
    )

    return h.view('_shared/prns/views/prn', {
      schemeId,
      organisationName:
        prn?.recipient?.displayName || complianceSchemeName(request),
      year,
      prn,
      isStatusEditable: isPrnStatusEditable(prn),
      canAcceptOrReject: canAcceptOrRejectPrns(request),
      isAcceptanceConfirmation,
      isRejectionConfirmation,
      tonnageInWords: digitsAsWords(prn?.tonnage),
      decemberWasteFlash: buildDecemberWasteFlash(prn, locale, { now: now() }),
      gotoPrnConfirmAccept: withForwardedPrefix(
        request,
        (hasAcceptanceYearChoice(prn, { now: now() })
          ? csoChooseYearPrnPath
          : csoConfirmAcceptPrnPath)(schemeId, request.params.prnId, queryYear)
      ),
      gotoPrnConfirmReject: withForwardedPrefix(
        request,
        csoConfirmRejectPrnPath(schemeId, request.params.prnId, queryYear)
      ),
      // Prefer wherever the user actually came from (eg the check-selection
      // review page), falling back to the PRNs list only when there's no
      // usable navigation history.
      backLink: resolveBackLinkHref(request, {
        fallbackUrl: csoPrnsPath(schemeId, queryYear ?? year)
      }),
      acceptOrRejectMoreYear: chosenYear,
      acceptOrRejectMoreLink: withForwardedPrefix(
        request,
        csoPrnsPath(schemeId, chosenYear)
      ),
      obligationsYear,
      showObligationsLink:
        Boolean(obligationsYear) && config.get('features.manageObligations'),
      // With no year (a rejected PRN has none) the obligations button opens
      // the Choose a year page.
      obligationsLink: withForwardedPrefix(
        request,
        obligationsYear
          ? csoObligationsHomePath(schemeId, obligationsYear)
          : csoObligationsChooseYearPath(schemeId)
      ),
      obligationsLinkOnCdp: config.get('features.manageObligations'),
      packagingObligationsLink: packagingLink(
        config.get('eprPackaging.manageYourRecyclingObligationsUrl'),
        { locale, year: obligationsYear }
      ),
      regulatorName: regulator.nameWithArticle,
      regulatorEmail: regulator.email,
      regulation43Url: REGULATION_43_URL
    })
  }
}

export const prnRoutes = [prnSingleController]
