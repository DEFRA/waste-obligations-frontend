import { organisation } from '#/server/common/routes/middleware/organisation.js'
import { pickLatestSubmittedDeclarationForYear } from '#/server/routes/_shared/compliance/compliance-declaration.js'
import { countryFromNationId } from '#/server/routes/_shared/compliance/regulator.js'

/**
 * Loads the organisation only when the page needs it to name the regulator: the
 * year has no submitted certificate or statement of compliance, and there is no
 * compliance scheme whose nation already says who the regulator is. Otherwise a
 * failed lookup would take down a page that does not use it. Runs after the
 * `declarations` pre handler.
 */
export const organisationForMissingDeclaration = {
  assign: 'organisation',
  method: (request, h) =>
    pickLatestSubmittedDeclarationForYear(
      request.pre.declarations,
      request.query.year
    ) ||
    countryFromNationId(request.pre.currentComplianceScheme?.scheme?.nationId)
      ? null
      : organisation.method(request, h)
}
