import { parallelReads } from '#/server/common/routes/middleware/parallel-reads.js'
import { renderValidationFailAction } from '#/server/common/helpers/validation-fail-action.js'
import {
  buildObligationsPrnsCsvRoute,
  buildPrnsCsvRoute
} from '#/server/routes/_shared/obligations/prns-csv-routes.js'
import { buildComplianceRecordRoute } from '#/server/routes/_shared/obligations/compliance-record-routes.js'
import { buildPreviousYearRoute } from '#/server/routes/_shared/obligations/previous-year-routes.js'
import { statementViewUrl } from '#/server/routes/cso/compliance/statement-view/controller.js'
import { buildObligationsChooseYearRoutes } from '#/server/routes/_shared/obligations/choose-year-routes.js'
import {
  csoComplianceRecordPath,
  csoObligationsHomePath,
  csoObligationMaterialPath,
  csoPrnsCsvPath,
  csoObligationsPrnsCsvPath,
  csoPreviousYearPath,
  backToYearPage
} from '#/server/routes/_shared/obligations/obligations-paths.js'
import {
  buildLockedYearDeclarationRedirect,
  homeOrganisation
} from '#/server/routes/_shared/obligations/_middlewares/locked-year-declaration-redirect.js'
import { buildLockedYearPreviousYearRedirect } from '#/server/routes/_shared/obligations/_middlewares/locked-year-previous-year-redirect.js'
import { buildObligationsYearRule } from '#/server/routes/_shared/obligations/_middlewares/obligations-year-rule.js'
import { buildPreviousYearYearRule } from '#/server/routes/_shared/obligations/_middlewares/previous-year-year-rule.js'
import * as middlewares from '#/server/routes/_shared/obligations/_middlewares/index.js'
import { organisationForMissingDeclaration } from '#/server/routes/_shared/obligations/_middlewares/organisation-for-missing-declaration.js'
import {
  csoObligationsPre,
  csoObligationsRouteOptions
} from '#/server/routes/_shared/obligations/obligations-route-options.js'
import {
  csoObligationsParamsSchema,
  csoObligationMaterialParamsSchema,
  obligationsYearQuerySchema
} from '#/server/routes/_shared/obligations/schema.js'
import { buildMaterialCalculationViewModel } from '#/server/routes/_shared/obligations/view-model/material-calculation-view-model.js'
import { buildManageObligationsViewModel } from '#/server/routes/_shared/obligations/view-model/manage-obligations-view-model.js'

const obligationsYearRule = buildObligationsYearRule({
  paramKey: 'schemeId',
  obligationsPath: csoObligationsHomePath,
  compliancePath: csoComplianceRecordPath
})

const previousYearYearRule = buildPreviousYearYearRule({
  paramKey: 'schemeId',
  obligationsPath: csoObligationsHomePath,
  compliancePath: csoComplianceRecordPath
})

// A year whose deadline has passed and which has a submitted certificate or
// statement goes to that document rather than the page.
const lockedYearDeclarationRedirect = buildLockedYearDeclarationRedirect({
  paramKey: 'schemeId',
  declarationViewUrl: statementViewUrl
})

// The download has its own rule so an out-of-range year redirects to a file,
// not to the page.
const obligationsPrnsCsvYearRule = buildObligationsYearRule({
  paramKey: 'schemeId',
  obligationsPath: csoObligationsPrnsCsvPath,
  compliancePath: csoPrnsCsvPath
})

// A material page for a year whose deadline has passed shows the previous year
// page instead.
const lockedYearPreviousYearRedirect = buildLockedYearPreviousYearRedirect({
  paramKey: 'schemeId',
  previousYearPath: csoPreviousYearPath
})

const obligationMaterialYearRule = buildObligationsYearRule({
  paramKey: 'schemeId',
  obligationsPath: (id, year, request) =>
    csoObligationMaterialPath(id, request.params.material, year),
  compliancePath: csoComplianceRecordPath
})

export const obligationsHomeController = {
  method: 'GET',
  path: '/cso/{schemeId}/obligations',
  options: {
    ...csoObligationsRouteOptions,
    pre: csoObligationsPre(
      middlewares.allUsers,
      obligationsYearRule,
      lockedYearDeclarationRedirect,
      ...parallelReads(
        homeOrganisation,
        middlewares.obligationsForYear,
        middlewares.declarations,
        middlewares.awaitingAcceptancePrns
      )
    )
  },
  handler(request, h) {
    const obligationYear = request.query.year

    const viewModel = buildManageObligationsViewModel({
      request,
      userType: 'cso',
      obligationYear
    })

    return h.view('_shared/obligations/views/obligations-home', viewModel)
  }
}

export const obligationMaterialController = {
  method: 'GET',
  path: '/cso/{schemeId}/obligations/{material}',
  options: {
    validate: {
      params: csoObligationMaterialParamsSchema,
      query: obligationsYearQuerySchema,
      failAction: renderValidationFailAction
    },
    pre: [
      middlewares.currentComplianceScheme,
      middlewares.allUsers,
      obligationMaterialYearRule,
      lockedYearPreviousYearRedirect,
      ...parallelReads(middlewares.organisation, middlewares.obligationsForYear)
    ]
  },
  handler(request, h) {
    const viewModel = buildMaterialCalculationViewModel({
      request,
      userType: 'cso',
      obligationYear: request.query.year,
      material: request.params.material
    })

    return h.view('_shared/obligations/views/obligation-material', viewModel)
  }
}

export const obligationsChooseYearRoutes = buildObligationsChooseYearRoutes({
  path: '/cso/{schemeId}/obligations/choose-year',
  paramKey: 'schemeId',
  paramsSchema: csoObligationsParamsSchema,
  pre: [middlewares.currentComplianceScheme, middlewares.allUsers],
  obligationsPath: csoObligationsHomePath,
  compliancePath: csoComplianceRecordPath,
  previousYearPath: csoPreviousYearPath
})

export const obligationsPreviousYearRoute = buildPreviousYearRoute({
  path: '/cso/{schemeId}/obligations/previous-year',
  paramKey: 'schemeId',
  paramsSchema: csoObligationsParamsSchema,
  pre: [
    middlewares.currentComplianceScheme,
    middlewares.allUsers,
    previousYearYearRule,
    middlewares.declarations,
    organisationForMissingDeclaration
  ],
  isProducer: false,
  declarationViewUrl: statementViewUrl
})

export const obligationsComplianceRecordRoute = buildComplianceRecordRoute({
  path: '/cso/{schemeId}/obligations/compliance-record',
  paramsSchema: csoObligationsParamsSchema,
  pre: [
    middlewares.currentComplianceScheme,
    middlewares.allUsers,
    middlewares.organisation
  ],
  isProducer: false,
  paramKey: 'schemeId',
  downloadPrnsPath: csoPrnsCsvPath
})

export const obligationsPrnsCsvRoute = buildPrnsCsvRoute({
  path: '/cso/{schemeId}/obligations/compliance-record/prns.csv',
  paramKey: 'schemeId',
  paramsSchema: csoObligationsParamsSchema,
  pre: [middlewares.currentComplianceScheme, middlewares.allUsers],
  backPath: (id) => csoComplianceRecordPath(id)
})

export const obligationsPrnsCsvDownloadRoute = buildObligationsPrnsCsvRoute({
  path: '/cso/{schemeId}/obligations/prns.csv',
  paramKey: 'schemeId',
  paramsSchema: csoObligationsParamsSchema,
  pre: [
    middlewares.currentComplianceScheme,
    middlewares.allUsers,
    obligationsPrnsCsvYearRule
  ],
  backPath: backToYearPage(csoObligationsHomePath, csoPreviousYearPath)
})

export const obligationsRoutes = [
  obligationsHomeController,
  obligationMaterialController,
  ...obligationsChooseYearRoutes,
  obligationsPreviousYearRoute,
  obligationsComplianceRecordRoute,
  obligationsPrnsCsvRoute,
  obligationsPrnsCsvDownloadRoute
]
