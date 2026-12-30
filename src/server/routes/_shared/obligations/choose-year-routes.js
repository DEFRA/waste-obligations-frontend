import { config } from '#/config/config.js'
import { now } from '#/server/common/helpers/clock.js'
import { getLocale } from '#/server/common/helpers/i18n/get-locale.js'
import { translate } from '#/server/common/helpers/i18n/translate.js'
import { resolvePackagingEntryBackLink } from '#/server/common/helpers/navigation/back-link.js'
import { packagingLink } from '#/server/common/helpers/packaging-link.js'
import { renderValidationFailAction } from '#/server/common/helpers/validation-fail-action.js'
import {
  COMPLIANCE_RECORD_YEAR,
  getSelectableYears,
  isPreviousYear
} from './selectable-years.js'

const CHOOSE_YEAR_VIEW = '_shared/obligations/views/choose-year'
const YEAR_FIELD_ID = 'obligationYear'

// The year last chosen, kept per organisation or scheme so the page shows it
// selected when the user goes back to it.
export function chosenYearSessionKey(paramKey, id) {
  return `obligationsChosenYear:${paramKey}:${id}`
}

function renderPage(request, h, years, { chosenYear, formErrors = null } = {}) {
  return h.view(CHOOSE_YEAR_VIEW, {
    // The page is the way in from account home, so Back always returns there,
    // not to a year page the user went on to. Account home is another service,
    // so the link is not prefixed, and a Welsh user returns to it in Welsh.
    backLink: packagingLink(config.get('eprPackaging.homeUrl'), {
      locale: getLocale(request)
    }),
    yearItems: years.map((year, index) => ({
      value: year,
      text: String(year),
      id: index === 0 ? YEAR_FIELD_ID : `${YEAR_FIELD_ID}-${year}`,
      checked: year === chosenYear
    })),
    fieldId: YEAR_FIELD_ID,
    formErrors
  })
}

function buildYearRequiredErrors(request) {
  const message = translate(
    getLocale(request),
    'obligations.chooseYear.errors.selectYear'
  )

  return {
    summary: [{ text: message, href: `#${YEAR_FIELD_ID}` }],
    message
  }
}

/**
 * Builds the GET + POST routes for the "Choose a year" page: the user picks the
 * year of recycling obligations to manage, and is sent to that year's
 * obligations page (or to the compliance page for a year with no obligations).
 * The chosen year is kept in the session and shown selected on a later visit,
 * while it can still be chosen, unless that visit comes from account home.
 *
 * @param {object} options
 * @param {string} options.path      Hapi route path for the page.
 * @param {string} options.paramKey  `'organisationId'` or `'schemeId'`.
 * @param {object} options.paramsSchema Joi schema for the route params.
 * @param {Array}  options.pre       Route `pre` handlers.
 * @param {(id: string, year?: number) => string} options.obligationsPath
 * @param {(id: string, year: number) => string} options.compliancePath
 * @param {(id: string, year: number) => string} options.previousYearPath
 *   The page for a year whose deadline has passed.
 * @returns {[object, object]} `[getController, postController]`
 */
export function buildObligationsChooseYearRoutes({
  path,
  paramKey,
  paramsSchema,
  pre,
  obligationsPath,
  compliancePath,
  previousYearPath
}) {
  const options = {
    validate: { params: paramsSchema, failAction: renderValidationFailAction },
    pre
  }

  const getController = {
    method: 'GET',
    path,
    options,
    handler(request, h) {
      const id = request.params[paramKey]
      const sessionKey = chosenYearSessionKey(paramKey, id)

      const redirectedKey = `${sessionKey}:redirected`
      const redirected = request.yar.get(redirectedKey)
      request.yar.clear(redirectedKey)

      // Opened from account home, the page starts again with no year selected.
      // A browser keeps the referrer for reload and its Back button, so the
      // redirect drops it: otherwise they would count as opening it again.
      // The session marker stops a loop if the referrer is still sent.
      if (!redirected && resolvePackagingEntryBackLink(request)) {
        request.yar.set(sessionKey, null)
        request.yar.set(redirectedKey, true)

        return h.redirect(request.path).header('Referrer-Policy', 'no-referrer')
      }

      return renderPage(request, h, getSelectableYears(now()), {
        chosenYear: request.yar.get(sessionKey)
      })
    }
  }

  const postController = {
    method: 'POST',
    path,
    options,
    handler(request, h) {
      const years = getSelectableYears(now())
      const submitted = String(request.payload?.[YEAR_FIELD_ID] ?? '')
      const year = /^\d{4}$/.test(submitted) ? Number(submitted) : Number.NaN

      if (!years.includes(year)) {
        return renderPage(request, h, years, {
          formErrors: buildYearRequiredErrors(request)
        })
      }

      const id = request.params[paramKey]
      const previousYear = isPreviousYear(year, now())

      // A previous year is not kept: Back from its page shows nothing selected.
      request.yar.set(
        chosenYearSessionKey(paramKey, id),
        previousYear ? null : year
      )

      let target

      if (year === COMPLIANCE_RECORD_YEAR) {
        target = compliancePath(id, year)
      } else if (previousYear) {
        target = previousYearPath(id, year)
      } else {
        target = obligationsPath(id, year)
      }

      return h.redirect(target)
    }
  }

  return [getController, postController]
}
