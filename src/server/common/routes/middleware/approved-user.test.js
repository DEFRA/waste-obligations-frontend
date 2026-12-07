import Boom from '@hapi/boom'
import { describe, expect, test, vi } from 'vitest'

import {
  EPR_PACKAGING_APPROVED_PERSON_SERVICE_ROLE,
  EPR_PACKAGING_DELEGATED_PERSON_SERVICE_ROLE,
  EPR_PACKAGING_BASIC_USER_SERVICE_ROLE
} from '#/server/auth/constants.js'
import { allUsers, approvedUser, noteUser } from './approved-user.js'

function mockRequest({ user, path = '/unknown/restricted' } = {}) {
  return {
    path,
    yar: { get: vi.fn(() => user) },
    logger: { warn: vi.fn() }
  }
}

describe('approvedUser middleware', () => {
  test('is assigned as `approvedUser`', () => {
    expect(approvedUser.assign).toBe('approvedUser')
  })

  test('reads the user from the `user` session key', () => {
    const request = mockRequest({
      user: {
        id: 'user-1',
        serviceRole: EPR_PACKAGING_APPROVED_PERSON_SERVICE_ROLE
      }
    })

    approvedUser.method(request)

    expect(request.yar.get).toHaveBeenCalledWith('user')
  })

  test.each([
    ['approved', EPR_PACKAGING_APPROVED_PERSON_SERVICE_ROLE],
    ['delegated', EPR_PACKAGING_DELEGATED_PERSON_SERVICE_ROLE]
  ])('returns true for %s users', (_label, serviceRole) => {
    const request = mockRequest({ user: { id: 'user-1', serviceRole } })

    expect(approvedUser.method(request)).toBe(true)
    expect(request.logger.warn).not.toHaveBeenCalled()
  })

  test('throws forbidden for basic users', () => {
    const request = mockRequest({
      user: { id: 'user-1', serviceRole: EPR_PACKAGING_BASIC_USER_SERVICE_ROLE }
    })

    try {
      approvedUser.method(request)
      expect.fail('Expected approvedUser to throw')
    } catch (error) {
      expect(Boom.isBoom(error)).toBe(true)
      expect(error.output.statusCode).toBe(403)
    }
  })

  test('throws forbidden when there is no user in the session', () => {
    const request = mockRequest({ user: undefined })

    expect(() => approvedUser.method(request)).toThrow(
      expect.objectContaining({ isBoom: true })
    )
  })

  test('logs a producer-specific warning for producer routes', () => {
    const request = mockRequest({
      user: {
        id: 'user-9',
        serviceRole: EPR_PACKAGING_BASIC_USER_SERVICE_ROLE
      },
      path: '/producer/abc/prns'
    })

    expect(() => approvedUser.method(request)).toThrow()
    expect(request.logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('restricted producer page')
    )
    expect(request.logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('userId=user-9, serviceRole=Basic User')
    )
  })

  test('logs a CSO-specific warning for CSO routes', () => {
    const request = mockRequest({
      user: {
        id: 'user-9',
        serviceRole: EPR_PACKAGING_BASIC_USER_SERVICE_ROLE
      },
      path: '/cso/abc/prns'
    })

    expect(() => approvedUser.method(request)).toThrow()
    expect(request.logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('restricted cso page')
    )
  })

  test('logs a compliance-specific warning for other restricted routes', () => {
    const request = mockRequest({
      user: {
        id: 'user-9',
        serviceRole: EPR_PACKAGING_BASIC_USER_SERVICE_ROLE
      },
      path: '/unknown/restricted'
    })

    expect(() => approvedUser.method(request)).toThrow()
    expect(request.logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('restricted compliance page')
    )
  })
})

describe('allUsers middleware', () => {
  test.each([
    ['approved', EPR_PACKAGING_APPROVED_PERSON_SERVICE_ROLE, true],
    ['delegated', EPR_PACKAGING_DELEGATED_PERSON_SERVICE_ROLE, true],
    ['basic', EPR_PACKAGING_BASIC_USER_SERVICE_ROLE, false]
  ])(
    'lets %s users in, recording whether they can act (%s)',
    (_label, serviceRole, canAct) => {
      const request = mockRequest({ user: { id: 'user-1', serviceRole } })

      expect(allUsers.method(request)).toBe(canAct)
      expect(request.logger.warn).not.toHaveBeenCalled()
    }
  )

  test('throws forbidden for a user with no recognised service role', () => {
    const request = mockRequest({
      user: { id: 'user-1', serviceRole: 'Unknown' }
    })

    expect(() => allUsers.method(request)).toThrow(
      expect.objectContaining({
        output: expect.objectContaining({ statusCode: 403 })
      })
    )
  })
})

describe('noteUser middleware', () => {
  test('is assigned as `canActOnNotes`', () => {
    expect(noteUser.assign).toBe('canActOnNotes')
  })

  test.each([
    ['approved', EPR_PACKAGING_APPROVED_PERSON_SERVICE_ROLE],
    ['delegated', EPR_PACKAGING_DELEGATED_PERSON_SERVICE_ROLE],
    ['basic', EPR_PACKAGING_BASIC_USER_SERVICE_ROLE]
  ])('lets %s users accept and reject notes', (_label, serviceRole) => {
    const request = mockRequest({ user: { id: 'user-1', serviceRole } })

    expect(noteUser.method(request)).toBe(true)
    expect(request.logger.warn).not.toHaveBeenCalled()
  })

  test('throws forbidden and logs for a user with no recognised service role', () => {
    const request = mockRequest({
      user: { id: 'user-9', serviceRole: 'Unknown' },
      path: '/cso/abc/prns'
    })

    expect(() => noteUser.method(request)).toThrow(
      expect.objectContaining({
        output: expect.objectContaining({ statusCode: 403 })
      })
    )
    expect(request.logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('cso page without a recognised service role')
    )
  })

  test('throws forbidden when there is no user in the session', () => {
    expect(() => noteUser.method(mockRequest({ user: undefined }))).toThrow(
      expect.objectContaining({ isBoom: true })
    )
  })
})
