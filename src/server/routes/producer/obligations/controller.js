import { parallelReads } from '#/server/common/routes/middleware/parallel-reads.js'
import { renderValidationFailAction } from '#/server/common/helpers/validation-fail-action.js'
import {
  buildObligationsPrnsCsvRoute,
  buildPrnsCsvRoute
} from '#/server/routes/_shared/obligations/prns-csv-routes.js'
import { buildComplianceRecordRoute } from '#/server/routes/_shared/obligations/compliance-record-routes.js'
import { buildPreviousYearRoute } from '#/server/routes/_shared/obligations/previous-year-routes.js'
import { certificateViewUrl } from '#/server/routes/producer/compliance/certificate-view/controller.js'
import { buildObligationsChooseYearRoutes } from '#/server/routes/_shared/obligations/choose-year-routes.js'
import {
  producerComplianceRecordPath,
  producerObligationsHomePath,
  producerObligationMaterialPath,
  producerPrnsCsvPath,
  producerObligationsPrnsCsvPath,
  producerPreviousYearPath,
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
  producerObligationsPre,
  producerObligationsRouteOptions
} from '#/server/routes/_shared/obligations/obligations-route-options.js'
import {
  producerObligationsParamsSchema,
  producerObligationMaterialParamsSchema,
  obligationsYearQuerySchema
} from '#/server/routes/_shared/obligations/schema.js'
import { buildMaterialCalculationViewModel } from '#/server/routes/_shared/obligations/view-model/material-calculation-view-model.js'
import { buildManageObligationsViewModel } from '#/server/routes/_shared/obligations/view-model/manage-obligations-view-model.js'

const obligationsYearRule = buildObligationsYearRule({
  paramKey: 'organisationId',
  obligationsPath: producerObligationsHomePath,
  compliancePath: producerComplianceRecordPath
})

const previousYearYearRule = buildPreviousYearYearRule({
  paramKey: 'organisationId',
  obligationsPath: producerObligationsHomePath,
  compliancePath: producerComplianceRecordPath
})

// A year whose deadline has passed and which has a submitted certificate or
// statement goes to that document rather than the page.
const lockedYearDeclarationRedirect = buildLockedYearDeclarationRedirect({
  paramKey: 'organisationId',
  declarationViewUrl: certificateViewUrl
})

// The download has its own rule so an out-of-range year redirects to a file,
// not to the page.
const obligationsPrnsCsvYearRule = buildObligationsYearRule({
  paramKey: 'organisationId',
  obligationsPath: producerObligationsPrnsCsvPath,
  compliancePath: producerPrnsCsvPath
})

// A material page for a year whose deadline has passed shows the previous year
// page instead.
const lockedYearPreviousYearRedirect = buildLockedYearPreviousYearRedirect({
  paramKey: 'organisationId',
  previousYearPath: producerPreviousYearPath
})

const obligationMaterialYearRule = buildObligationsYearRule({
  paramKey: 'organisationId',
  obligationsPath: (id, year, request) =>
    producerObligationMaterialPath(id, request.params.material, year),
  compliancePath: producerComplianceRecordPath
})

export const obligationsHomeController = {
  method: 'GET',
  path: '/producer/{organisationId}/obligations',
  options: {
    ...producerObligationsRouteOptions,
    pre: producerObligationsPre(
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
      userType: 'producer',
      obligationYear
    })

    return h.view('_shared/obligations/views/obligations-home', viewModel)
  }
}

export const obligationMaterialController = {
  method: 'GET',
  path: '/producer/{organisationId}/obligations/{material}',
  options: {
    validate: {
      params: producerObligationMaterialParamsSchema,
      query: obligationsYearQuerySchema,
      failAction: renderValidationFailAction
    },
    pre: [
      middlewares.currentOrganisation,
      middlewares.allUsers,
      obligationMaterialYearRule,
      lockedYearPreviousYearRedirect,
      ...parallelReads(middlewares.organisation, middlewares.obligationsForYear)
    ]
  },
  handler(request, h) {
    const viewModel = buildMaterialCalculationViewModel({
      request,
      userType: 'producer',
      obligationYear: request.query.year,
      material: request.params.material
    })

    return h.view('_shared/obligations/views/obligation-material', viewModel)
  }
}

export const obligationsChooseYearRoutes = buildObligationsChooseYearRoutes({
  path: '/producer/{organisationId}/obligations/choose-year',
  paramKey: 'organisationId',
  paramsSchema: producerObligationsParamsSchema,
  pre: [middlewares.currentOrganisation, middlewares.allUsers],
  obligationsPath: producerObligationsHomePath,
  compliancePath: producerComplianceRecordPath,
  previousYearPath: producerPreviousYearPath
})

export const obligationsPreviousYearRoute = buildPreviousYearRoute({
  path: '/producer/{organisationId}/obligations/previous-year',
  paramKey: 'organisationId',
  paramsSchema: producerObligationsParamsSchema,
  pre: [
    middlewares.currentOrganisation,
    middlewares.allUsers,
    previousYearYearRule,
    middlewares.declarations,
    organisationForMissingDeclaration
  ],
  isProducer: true,
  declarationViewUrl: certificateViewUrl
})

export const obligationsComplianceRecordRoute = buildComplianceRecordRoute({
  path: '/producer/{organisationId}/obligations/compliance-record',
  paramsSchema: producerObligationsParamsSchema,
  pre: [
    middlewares.currentOrganisation,
    middlewares.allUsers,
    middlewares.organisation
  ],
  isProducer: true,
  paramKey: 'organisationId',
  downloadPrnsPath: producerPrnsCsvPath
})

export const obligationsPrnsCsvRoute = buildPrnsCsvRoute({
  path: '/producer/{organisationId}/obligations/compliance-record/prns.csv',
  paramKey: 'organisationId',
  paramsSchema: producerObligationsParamsSchema,
  pre: [middlewares.currentOrganisation, middlewares.allUsers],
  backPath: (id) => producerComplianceRecordPath(id)
})

export const obligationsPrnsCsvDownloadRoute = buildObligationsPrnsCsvRoute({
  path: '/producer/{organisationId}/obligations/prns.csv',
  paramKey: 'organisationId',
  paramsSchema: producerObligationsParamsSchema,
  pre: [
    middlewares.currentOrganisation,
    middlewares.allUsers,
    obligationsPrnsCsvYearRule
  ],
  backPath: backToYearPage(
    producerObligationsHomePath,
    producerPreviousYearPath
  )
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
