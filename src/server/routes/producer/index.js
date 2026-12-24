import { certificateRoutes } from './compliance/certificate/controller.js'
import { certificateSubmitRoutes } from './compliance/certificate-submit/controller.js'
import { certificateSuccessRoutes } from './compliance/certificate-success/controller.js'
import { certificateViewRoutes } from './compliance/certificate-view/controller.js'
import { obligationsRoutes } from './obligations/controller.js'
import { prnRoutes } from './prns/prn/controller.js'
import { prnConfirmAcceptRoutes } from './prns/prn/confirm-accept/controller.js'
import { prnConfirmRejectRoutes } from './prns/prn/confirm-reject/controller.js'
import { prnChooseYearRoutes } from './prns/prn/choose-year/controller.js'
import { prnsListRoutes } from './prns/controller.js'
import { prnsCheckSelectionRoutes } from './prns/check-selection/controller.js'
import { prnsAcceptedSelectionRoutes } from './prns/accepted-selection/controller.js'

export const producer = {
  plugin: {
    name: 'producer',
    register(server) {
      const routes = [
        ...certificateRoutes,
        ...certificateSubmitRoutes,
        ...certificateSuccessRoutes,
        ...certificateViewRoutes
      ]

      routes.push(
        ...prnsListRoutes,
        ...prnsCheckSelectionRoutes,
        ...prnsAcceptedSelectionRoutes,
        ...prnRoutes,
        ...prnConfirmAcceptRoutes,
        ...prnConfirmRejectRoutes,
        ...prnChooseYearRoutes,
        ...obligationsRoutes
      )

      server.route(routes)
    }
  }
}
