import { statusCodes } from '../constants/status-codes.js'
import { getLocale } from './i18n/get-locale.js'
import { translate } from './i18n/translate.js'

// An address the service rejects is shown as the standard 'Page not found'
// page, with the bad request status kept.
const REJECTED_ADDRESS_PAGE_TITLE_KEY = 'errorPages.404.pageTitle'

// Fixed wording per rule: Joi's own messages can repeat submitted values.
const RULE_EXPLANATIONS = {
  'any.only': 'is not an allowed value',
  'any.required': 'is missing',
  'number.base': 'is not a number',
  'number.integer': 'is not a whole number',
  'number.max': 'is above the maximum allowed',
  'number.min': 'is below the minimum allowed',
  'string.guid': 'is not a valid ID'
}

function failureReason(source, detail) {
  if (!detail) {
    return `${source} is not valid`
  }

  // The name of an unexpected field is chosen by whoever sent the request.
  if (detail.type === 'object.unknown') {
    return `${source} contains a field that is not allowed`
  }

  const field = [source, ...(detail.path ?? [])].join('.')

  return `${field} ${RULE_EXPLANATIONS[detail.type] ?? 'is not valid'}`
}

function logValidationFailure(request, error) {
  const source = error?.output?.payload?.validation?.source ?? 'request'
  const detail = error?.details?.[0]

  request.logger.warn(
    {
      event: {
        action: 'request_validation_failed',
        outcome: 'failure',
        reason: failureReason(source, detail),
        reference: request.route.path
      },
      error: { code: detail?.type ?? 'validation.unknown' },
      http: { response: { status_code: statusCodes.badRequest } }
    },
    'Request validation failed'
  )
}

export function renderValidationFailAction(request, h, error) {
  logValidationFailure(request, error)

  const locale = getLocale(request)
  const pageTitle = translate(locale, REJECTED_ADDRESS_PAGE_TITLE_KEY)

  return h
    .view('error/index', {
      pageTitle,
      heading: pageTitle,
      message: pageTitle,
      statusCode: statusCodes.badRequest
    })
    .code(statusCodes.badRequest)
    .takeover()
}
