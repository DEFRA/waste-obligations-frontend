import Boom from '@hapi/boom'

import { now } from '#/server/common/helpers/clock.js'
import {
  COMPLIANCE_RECORD_YEAR,
  getSelectableYears
} from '#/server/routes/_shared/obligations/selectable-years.js'

/**
 * The year rule of the previous year page. A year up to and including the
 * compliance record year goes to that year's compliance record page. A year
 * beyond those Choose a year offers does not exist for this page: it is not
 * found. Any other year carries on to the page.
 *
 * Runs before the pre handlers that load data, so no data is requested for a
 * year the page will not show.
 *
 * @param {object} options
 * @param {string} options.paramKey  `'organisationId'` or `'schemeId'`.
 * @param {(id: string, year: number, request: object) => string} options.compliancePath
 */
export function buildPreviousYearYearRule({ paramKey, compliancePath }) {
  return {
    method(request, h) {
      const id = request.params[paramKey]
      const { year } = request.query

      if (year <= COMPLIANCE_RECORD_YEAR) {
        return h
          .redirect(compliancePath(id, COMPLIANCE_RECORD_YEAR, request))
          .takeover()
      }

      if (!getSelectableYears(now()).includes(year)) {
        throw Boom.notFound()
      }

      return h.continue
    }
  }
}
