import { parallelReads } from '#/server/common/routes/middleware/parallel-reads.js'
import * as complianceMiddlewares from '#/server/routes/_shared/compliance/_middlewares/index.js'
import * as csoPrnMiddlewares from '#/server/routes/cso/_middlewares/index.js'
import {
  selectSchemePrns,
  viewSchemePrns
} from '#/server/routes/_shared/prns/prns-route-options.js'
import { buildPrnsListRoutes } from '#/server/routes/_shared/prns/prns-list-routes.js'

const listReads = parallelReads(
  complianceMiddlewares.organisation,
  csoPrnMiddlewares.prns
)

export const prnsListRoutes = buildPrnsListRoutes({
  path: '/cso/{schemeId}/prns',
  paramKey: 'schemeId',
  userType: 'cso',
  viewPre: viewSchemePrns(...listReads),
  pre: selectSchemePrns(...listReads)
})

export const [
  prnsListController,
  prnsListPostController,
  prnsSelectionController
] = prnsListRoutes
