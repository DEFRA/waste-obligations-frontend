import { parallelReads } from '#/server/common/routes/middleware/parallel-reads.js'
import * as complianceMiddlewares from '#/server/routes/_shared/compliance/_middlewares/index.js'
import * as producerPrnMiddlewares from '#/server/routes/producer/_middlewares/index.js'
import {
  selectProducerPrns,
  viewProducerPrns
} from '#/server/routes/_shared/prns/prns-route-options.js'
import { buildPrnsListRoutes } from '#/server/routes/_shared/prns/prns-list-routes.js'

const listReads = parallelReads(
  complianceMiddlewares.organisation,
  producerPrnMiddlewares.prns
)

export const prnsListRoutes = buildPrnsListRoutes({
  path: '/producer/{organisationId}/prns',
  paramKey: 'organisationId',
  userType: 'producer',
  viewPre: viewProducerPrns(...listReads),
  pre: selectProducerPrns(...listReads)
})

export const [
  prnsListController,
  prnsListPostController,
  prnsSelectionController
] = prnsListRoutes
