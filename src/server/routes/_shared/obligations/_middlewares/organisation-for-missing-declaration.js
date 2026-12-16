import { organisation } from '#/server/common/routes/middleware/organisation.js'
import { pickLatestSubmittedDeclarationForYear } from '#/server/routes/_shared/compliance/compliance-declaration.js'

/**
 * Loads the organisation only when the year has no submitted certificate or
 * statement of compliance, as that page alone names the organisation's
 * regulator. Otherwise a failed lookup would take down a page that does not use
 * it. Runs after the `declarations` pre handler.
 */
export const organisationForMissingDeclaration = {
  assign: 'organisation',
  method: (request, h) =>
    pickLatestSubmittedDeclarationForYear(
      request.pre.declarations,
      request.query.year
    )
      ? null
      : organisation.method(request, h)
}
