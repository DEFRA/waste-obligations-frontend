import { formatComplianceSchemeDisplayName } from '#/server/routes/_shared/compliance/compliance-submit/organisation-formatters.js'
import { manageObligationsHref } from '#/server/routes/_shared/obligations/manage-obligations-href.js'
import { REGULATION_43_URL } from '#/config/constants.js'
import { getLocale } from '#/server/common/helpers/i18n/get-locale.js'
import { packagingLink } from '#/server/common/helpers/packaging-link.js'
import { withForwardedPrefix } from '#/server/common/helpers/proxy/forwarded-prefix.js'
import { getRegulatorDetails } from '#/server/routes/_shared/compliance/regulator.js'
import {
  csoChooseYearPrnPath,
  csoConfirmAcceptPrnPath,
  csoConfirmRejectPrnPath,
  csoPrnsPath
} from '#/server/routes/_shared/prns/prns-paths.js'
import { prnPageMaterialNames } from '#/server/routes/_shared/prns/prn-material-names.js'
import { resolvePrnPageYears } from '#/server/routes/_shared/prns/resolve-prn-year.js'
import { prnPageBackLink } from '#/server/routes/_shared/prns/prn-back-link.js'
import { digitsAsWords } from '#/server/routes/_shared/prns/digits-as-words.js'
import { isPrnStatusEditable } from '#/server/routes/_shared/prns/prn-status.js'
import {
  buildDecemberWasteFlash,
  hasAcceptanceYearChoice,
  isPrnExpired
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
      organisationName: formatComplianceSchemeDisplayName(
        request.pre?.organisation,
        // A note can have no obligation year, such as a rejected one
        prn?.obligationYear ?? prn?.accreditationYear,
        request.pre?.currentComplianceScheme?.scheme?.name
      ),
      year,
      prn,
      ...prnPageMaterialNames(locale, prn),
      isStatusEditable: isPrnStatusEditable(prn),
      canAcceptOrReject: canAcceptOrRejectPrns(request),
      isExpired: isPrnExpired(prn, { now: now() }),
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
      // Back to the Packaging search the note was opened from; otherwise
      // wherever the user came from (eg the check-selection review page),
      // falling back to the PRNs list when there's no usable history.
      backLink: prnPageBackLink(request, {
        year: queryYear ?? year,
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
      // With the page on, a year past its deadline goes to its previous year
      // page.
      obligationsLink:
        obligationsYear && config.get('features.manageObligations')
          ? manageObligationsHref(request, {
              userType: 'cso',
              id: schemeId,
              year: obligationsYear
            })
          : withForwardedPrefix(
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
