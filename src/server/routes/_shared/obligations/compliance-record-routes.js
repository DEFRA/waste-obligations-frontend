import { withForwardedPrefix } from '#/server/common/helpers/proxy/forwarded-prefix.js'
import { renderValidationFailAction } from '#/server/common/helpers/validation-fail-action.js'
import { buildPreviousYearRoute } from './previous-year-routes.js'
import { COMPLIANCE_RECORD_YEAR } from './selectable-years.js'

/**
 * Builds the GET route for the compliance record page: the page a user sees
 * for 2025 and earlier. It is the previous year page for 2025, except that
 * certificates and statements of compliance for that year were not submitted
 * in this service, so there is never one to link to and the page says why.
 *
 * @param {object} options
 * @param {string} options.path          Hapi route path for the page.
 * @param {object} options.paramsSchema  Joi schema for the route params.
 * @param {Array}  options.pre           Route `pre` handlers; must assign `organisation`.
 * @param {boolean} options.isProducer   Producer (certificate) or scheme (statement).
 * @param {(id: string) => string} options.downloadPrnsPath  The CSV download of the year's PRNs and PERNs.
 * @param {string} options.paramKey      The route param that holds the id.
 * @returns {object} The route.
 */
export function buildComplianceRecordRoute({
  path,
  paramsSchema,
  pre,
  isProducer,
  paramKey,
  downloadPrnsPath
}) {
  const previousYearRoute = buildPreviousYearRoute({
    path,
    paramKey,
    paramsSchema,
    pre,
    isProducer
  })

  return {
    ...previousYearRoute,
    // The year is fixed, so unlike the previous year page none is asked for in
    // the query.
    options: {
      validate: {
        params: paramsSchema,
        failAction: renderValidationFailAction
      },
      pre
    },
    handler(request, h) {
      const recordRequest = Object.create(request, {
        query: {
          value: { ...request.query, year: COMPLIANCE_RECORD_YEAR }
        },
        pre: { value: { ...request.pre, declarations: [] } }
      })

      return previousYearRoute.handler(recordRequest, {
        view: (view, model) =>
          h.view(view, {
            ...model,
            notSubmittedInService: true,
            downloadPrnsHref: withForwardedPrefix(
              request,
              downloadPrnsPath(request.params[paramKey])
            )
          })
      })
    }
  }
}
