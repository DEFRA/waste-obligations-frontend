import { formatComplianceSchemeDisplayName } from '#/server/routes/_shared/compliance/compliance-submit/organisation-formatters.js'
import { now } from '#/server/common/helpers/clock.js'
import {
  getComplianceYear,
  isFutureYearWindow
} from '#/server/common/helpers/compliance-year.js'
import { getLocale } from '#/server/common/helpers/i18n/get-locale.js'
import { resolvePackagingEntryBackLink } from '#/server/common/helpers/navigation/back-link.js'
import { packagingPrnSearchUrl } from '#/server/common/helpers/packaging-prn-search-url.js'
import {
  isApprovedOrDelegatedUser,
  isBasicUser
} from '#/server/common/routes/shared/user-permissions.js'
import { getRegulatorDetails } from '#/server/routes/_shared/compliance/regulator.js'
import { resolveAvailableAcceptanceYears } from '#/server/routes/_shared/prns/available-acceptance-years.js'
import {
  DEFAULT_GLASS_REMELT_TARGET_PERCENT,
  PAGE_LOCALE_BASE,
  buildAcceptRejectPath,
  buildChooseYearHref,
  buildDeadlineStatus,
  buildDownloadPrnsPath,
  buildMaterialHref,
  buildObligationTables,
  buildOrganisationFields,
  buildPageLinks,
  buildSubmitCertificatePath,
  buildSubmittedDeclaration
} from '#/server/routes/_shared/obligations/_middlewares/index.js'

/**
 * True once any material has data. A year with no obligations, or only
 * materials marked NoDataYet, has nothing to certify yet.
 */
function hasObligationData(obligations) {
  return (obligations ?? []).some((o) => o.status !== 'NoDataYet')
}

/**
 * Whether next year's December waste explanation applies: the year being
 * managed is still to come, next year can be chosen (December and January), and
 * an awaiting note can be accepted towards either year, so it counts in both.
 */
function hasDecemberWasteChoiceForFutureYear(obligationYear, prns, date) {
  return (
    obligationYear > getComplianceYear(date) &&
    isFutureYearWindow(date) &&
    (prns ?? []).some(
      (prn) =>
        prn.decemberWaste &&
        resolveAvailableAcceptanceYears(prn, { now: date }).length > 1
    )
  )
}

function resolveGlassTarget(obligations) {
  const glass = (obligations ?? []).find((o) => o.material === 'GlassRemelt')

  if (glass?.recyclingTarget != null) {
    return Math.round(glass.recyclingTarget * 100)
  }

  return DEFAULT_GLASS_REMELT_TARGET_PERCENT
}

/**
 * The submitted declaration (if any) and the single deadline tile that applies.
 */
function buildDeclarationState(
  request,
  { locale, isProducer, organisation, pathId, obligationYear, deadlineYear }
) {
  const declarations = request.pre.declarations
  const submittedDeclaration = buildSubmittedDeclaration({
    request,
    locale,
    isProducer,
    pathId,
    declarations,
    obligationYear
  })
  const deadlineStatus = buildDeadlineStatus({
    locale,
    isProducer,
    organisation,
    obligationYear,
    deadlineYear,
    declarations,
    submittedDeclaration,
    date: now()
  })

  return { submittedDeclaration, deadlineStatus }
}

export function buildManageObligationsViewModel({
  request,
  userType,
  obligationYear
}) {
  const locale = getLocale(request)
  const user = request.yar.get('user')
  const organisation = request.pre.organisation
  const obligations = request.pre.obligations
  const { nameWithArticle, name } = getRegulatorDetails(
    organisation?.businessCountry,
    locale,
    true
  )

  const isProducer = userType === 'producer'
  const pathId = isProducer
    ? request.params.organisationId
    : request.params.schemeId
  const deadlineYear = obligationYear + 1
  const date = now()
  const obligationsHaveData = hasObligationData(obligations)
  const routeContext = { isProducer, pathId, obligationYear }

  const { submittedDeclaration, deadlineStatus } = buildDeclarationState(
    request,
    { locale, isProducer, organisation, pathId, obligationYear, deadlineYear }
  )
  const { obligationsTableRows, glassTableRows } = buildObligationTables(
    obligations,
    locale,
    buildMaterialHref(request, routeContext),
    PAGE_LOCALE_BASE
  )

  return {
    locale,
    localeBase: PAGE_LOCALE_BASE,
    obligationYear,
    deadlineYear,
    ...buildOrganisationFields(
      organisation,
      isProducer,
      isProducer
        ? null
        : formatComplianceSchemeDisplayName(
            organisation,
            obligationYear,
            request.pre.currentComplianceScheme?.scheme?.name
          )
    ),
    regulatorName: name,
    regulatorNameWithArticle: nameWithArticle,
    awaitingAcceptanceCount: request.pre.awaitingAcceptancePrns?.total ?? 0,
    hasObligationData: obligationsHaveData,
    notCalculated: !obligationsHaveData,
    showDecemberWasteDetails: hasDecemberWasteChoiceForFutureYear(
      obligationYear,
      request.pre.awaitingAcceptancePrns?.prns,
      date
    ),
    showButton: Boolean(isApprovedOrDelegatedUser(user)),
    showLink:
      Boolean(isApprovedOrDelegatedUser(user)) || Boolean(isBasicUser(user)),
    glassTarget: resolveGlassTarget(obligations),
    obligationsTableRows,
    glassTableRows,
    acceptRejectPath: buildAcceptRejectPath(request, routeContext),
    downloadPrnsPath: buildDownloadPrnsPath(request, routeContext),
    prnSearchHref: packagingPrnSearchUrl(request, { year: obligationYear }),
    // Back goes to Choose a year whichever page the user saw before, except
    // for a user who came straight from Packaging: they return to account home.
    backLink:
      resolvePackagingEntryBackLink(request) ??
      buildChooseYearHref(request, routeContext),
    submitCertificatePath: buildSubmitCertificatePath(request, routeContext),
    ...buildPageLinks(request, pathId, isProducer, obligationYear),
    submittedDeclaration,
    ...deadlineStatus,
    isProducer
  }
}
