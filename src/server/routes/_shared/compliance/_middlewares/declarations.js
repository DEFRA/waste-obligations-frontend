import Boom from '@hapi/boom'

import { logApplicationError } from '#/server/common/helpers/logging/application-error.js'

import { resolveComplianceOrganisationId } from '#/server/common/routes/middleware/resolve-compliance-organisation-id.js'

export const declarations = {
  assign: 'declarations',
  method: async (request) => {
    const organisationId = resolveComplianceOrganisationId(request)
    const { year } = request.query

    // A page that checks the declarations early (the redirect for a year past
    // its deadline) and again in its own pre handlers asks the API once.
    const loaded = (request.app.loadedDeclarations ??= new Map())
    const key = `${organisationId}:${year}`

    if (loaded.has(key)) {
      return loaded.get(key)
    }

    try {
      const result =
        await request.server.app.wasteObligationsApi.getComplianceDeclarations(
          organisationId,
          year
        )
      loaded.set(key, result.complianceDeclarations)

      return result.complianceDeclarations
    } catch (error) {
      logApplicationError(
        request.logger,
        'warn',
        error,
        `Failed to load compliance declarations: organisationId=${organisationId}, year=${year}`
      )

      throw Boom.badImplementation(undefined, { cause: error })
    }
  }
}
