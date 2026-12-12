import Boom from '@hapi/boom'

import { now } from '#/server/common/helpers/clock.js'
import { getComplianceYear } from '#/server/common/helpers/compliance-year.js'
import { logApplicationError } from '#/server/common/helpers/logging/application-error.js'
import { resolveComplianceOrganisationId } from '#/server/common/routes/middleware/resolve-compliance-organisation-id.js'
import { loadAcceptablePrnsSummary } from '#/server/routes/_shared/prns/load-awaiting-acceptance-prns.js'

const PRNS_PAGE_SIZE = 100

export const awaitingAcceptancePrns = {
  assign: 'awaitingAcceptancePrns',
  method: async (request) => {
    const organisationId = resolveComplianceOrganisationId(request)
    const { year } = request.query

    // Only future years need note details for the December waste choice.
    const pageSize = year > getComplianceYear(now()) ? PRNS_PAGE_SIZE : 1
    try {
      const { prns, total } = await loadAcceptablePrnsSummary(
        request.server.app.wasteObligationsApi,
        organisationId,
        year,
        pageSize
      )

      return { prns, total, page: 1, pageSize }
    } catch (error) {
      logApplicationError(
        request.logger,
        'warn',
        error,
        `Failed to load awaiting acceptance PRNs: organisationId=${organisationId}, year=${year}`
      )

      throw Boom.badImplementation(undefined, { cause: error })
    }
  }
}
