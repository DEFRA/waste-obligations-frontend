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

function buildOrganisationSection(
  request,
  { locale, isProducer, obligationYear }
) {
  const organisation = request.pre.organisation
  const schemeName = isProducer
    ? null
    : formatComplianceSchemeDisplayName(
        organisation,
        obligationYear,
        request.pre.currentComplianceScheme?.scheme?.name
      )
  const { nameWithArticle, name } = getRegulatorDetails(
    organisation?.businessCountry,
    locale,
    true
  )

  return {
    ...buildOrganisationFields(organisation, isProducer, schemeName),
    regulatorName: name,
    regulatorNameWithArticle: nameWithArticle
  }
}

/**
 * The material tables, the awaiting notes and what to say about them.
 */
function buildObligationSection(request, { locale, routeContext }) {
  const obligations = request.pre.obligations
  const awaitingAcceptancePrns = request.pre.awaitingAcceptancePrns
  const obligationsHaveData = hasObligationData(obligations)
  const { obligationsTableRows, glassTableRows } = buildObligationTables(
    obligations,
    locale,
    buildMaterialHref(request, routeContext),
    PAGE_LOCALE_BASE
  )

  return {
    awaitingAcceptanceCount: awaitingAcceptancePrns?.total ?? 0,
    hasObligationData: obligationsHaveData,
    notCalculated: !obligationsHaveData,
    showDecemberWasteDetails: hasDecemberWasteChoiceForFutureYear(
      routeContext.obligationYear,
      awaitingAcceptancePrns?.prns,
      now()
    ),
    glassTarget: resolveGlassTarget(obligations),
    obligationsTableRows,
    glassTableRows
  }
}

function buildPermissionFields(user) {
  const isApprovedOrDelegated = Boolean(isApprovedOrDelegatedUser(user))

  return {
    showButton: isApprovedOrDelegated,
    showLink: isApprovedOrDelegated || Boolean(isBasicUser(user))
  }
}

function buildNavigationFields(request, routeContext) {
  const { isProducer, pathId, obligationYear } = routeContext

  return {
    acceptRejectPath: buildAcceptRejectPath(request, routeContext),
    downloadPrnsPath: buildDownloadPrnsPath(request, routeContext),
    prnSearchHref: packagingPrnSearchUrl(request, { year: obligationYear }),
    // Back goes to Choose a year whichever page the user saw before, except
    // for a user who came straight from Packaging: they return to account home.
    backLink:
      resolvePackagingEntryBackLink(request) ??
      buildChooseYearHref(request, routeContext),
    submitCertificatePath: buildSubmitCertificatePath(request, routeContext),
    ...buildPageLinks(request, pathId, isProducer, obligationYear)
  }
}

/**
 * The submitted declaration (if any) and the single deadline tile that applies.
 */
function buildDeclarationState(request, { locale, routeContext }) {
  const { isProducer, pathId, obligationYear } = routeContext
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
    organisation: request.pre.organisation,
    obligationYear,
    deadlineYear: obligationYear + 1,
    declarations,
    submittedDeclaration,
    date: now()
  })

  return { submittedDeclaration, ...deadlineStatus }
}

export function buildManageObligationsViewModel({
  request,
  userType,
  obligationYear
}) {
  const locale = getLocale(request)
  const isProducer = userType === 'producer'
  const pathId = isProducer
    ? request.params.organisationId
    : request.params.schemeId
  const routeContext = { isProducer, pathId, obligationYear }

  return {
    locale,
    localeBase: PAGE_LOCALE_BASE,
    obligationYear,
    deadlineYear: obligationYear + 1,
    ...buildOrganisationSection(request, {
      locale,
      isProducer,
      obligationYear
    }),
    ...buildObligationSection(request, { locale, routeContext }),
    ...buildPermissionFields(request.yar.get('user')),
    ...buildNavigationFields(request, routeContext),
    ...buildDeclarationState(request, { locale, routeContext }),
    isProducer
  }
}
