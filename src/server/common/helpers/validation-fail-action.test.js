import { describe, expect, test, vi } from 'vitest'
import { statusCodes } from '../constants/status-codes.js'
import { renderValidationFailAction } from './validation-fail-action.js'

function requestFor(lang) {
  return {
    query: { lang },
    route: { path: '/producer/{organisationId}/example' },
    logger: { warn: vi.fn() }
  }
}

function joiError(type, path, source = 'query') {
  return {
    details: [{ type, path, message: '"secret" must not be logged' }],
    output: { payload: { validation: { source } } }
  }
}

function toolkit() {
  return {
    view: vi.fn().mockReturnThis(),
    code: vi.fn().mockReturnThis(),
    takeover: vi.fn().mockReturnThis()
  }
}

describe('renderValidationFailAction', () => {
  test('renders the page not found page with a bad request status', () => {
    const mockView = vi.fn().mockReturnThis()
    const mockCode = vi.fn().mockReturnThis()
    const mockTakeover = vi.fn().mockReturnThis()
    const h = {
      view: mockView,
      code: mockCode,
      takeover: mockTakeover
    }

    renderValidationFailAction(requestFor('en'), h, {
      details: [{ message: 'ignored detail' }]
    })

    expect(mockView).toHaveBeenCalledWith('error/index', {
      pageTitle: 'Page not found',
      heading: 'Page not found',
      message: 'Page not found',
      statusCode: statusCodes.badRequest
    })
    expect(mockCode).toHaveBeenCalledWith(statusCodes.badRequest)
    expect(mockTakeover).toHaveBeenCalled()
  })

  test('renders the page not found page in Welsh', () => {
    const mockView = vi.fn().mockReturnThis()
    const mockCode = vi.fn().mockReturnThis()
    const mockTakeover = vi.fn().mockReturnThis()
    const h = {
      view: mockView,
      code: mockCode,
      takeover: mockTakeover
    }

    renderValidationFailAction(requestFor('cy'), h, {
      details: [{ message: 'ignored detail' }]
    })

    expect(mockView).toHaveBeenCalledWith('error/index', {
      pageTitle: 'Heb ddod o hyd i’r dudalen',
      heading: 'Heb ddod o hyd i’r dudalen',
      message: 'Heb ddod o hyd i’r dudalen',
      statusCode: statusCodes.badRequest
    })
  })

  test('renders the page not found page when details and message are empty', () => {
    const mockView = vi.fn().mockReturnThis()
    const mockCode = vi.fn().mockReturnThis()
    const mockTakeover = vi.fn().mockReturnThis()
    const h = {
      view: mockView,
      code: mockCode,
      takeover: mockTakeover
    }

    renderValidationFailAction(requestFor('en'), h, {
      details: [{ message: null }],
      message: ''
    })

    expect(mockView).toHaveBeenCalledWith('error/index', {
      pageTitle: 'Page not found',
      heading: 'Page not found',
      message: 'Page not found',
      statusCode: statusCodes.badRequest
    })
    expect(mockCode).toHaveBeenCalledWith(statusCodes.badRequest)
    expect(mockTakeover).toHaveBeenCalled()
  })
})

describe('validation failure logging', () => {
  test.each([
    ['number.max', ['year'], 'query.year is above the maximum allowed'],
    ['number.min', ['year'], 'query.year is below the minimum allowed'],
    ['number.base', ['year'], 'query.year is not a number'],
    ['number.integer', ['year'], 'query.year is not a whole number'],
    ['any.required', ['year'], 'query.year is missing'],
    [
      'string.guid',
      ['organisationId'],
      'query.organisationId is not a valid ID'
    ],
    ['any.only', ['material'], 'query.material is not an allowed value'],
    ['string.max', ['returnUrl'], 'query.returnUrl is not valid']
  ])('logs a warning for %s', (type, path, reason) => {
    const request = requestFor('en')

    renderValidationFailAction(request, toolkit(), joiError(type, path))

    expect(request.logger.warn).toHaveBeenCalledTimes(1)
    expect(request.logger.warn).toHaveBeenCalledWith(
      {
        event: {
          action: 'request_validation_failed',
          outcome: 'failure',
          reason,
          reference: '/producer/{organisationId}/example'
        },
        error: { code: type },
        http: { response: { status_code: statusCodes.badRequest } }
      },
      'Request validation failed'
    )
  })

  test('leaves out a field name the user supplied', () => {
    const request = requestFor('en')

    renderValidationFailAction(
      request,
      toolkit(),
      joiError('object.unknown', ['jane@example.com'], 'payload')
    )

    const [[fields, message]] = request.logger.warn.mock.calls
    expect(fields.event.reason).toBe(
      'payload contains a field that is not allowed'
    )
    expect(JSON.stringify([fields, message])).not.toContain('jane@example.com')
  })

  test('logs a generic reason when the error has no details', () => {
    const request = requestFor('en')

    renderValidationFailAction(request, toolkit(), new Error('secret'))

    const [[fields]] = request.logger.warn.mock.calls
    expect(fields.error.code).toBe('validation.unknown')
    expect(fields.event.reason).toBe('request is not valid')
    expect(JSON.stringify(fields)).not.toContain('secret')
  })
})
