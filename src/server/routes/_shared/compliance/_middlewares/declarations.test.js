import { describe, test, expect, vi } from 'vitest'

import { declarations } from './declarations.js'
import Boom from '@hapi/boom'

describe('declarations middleware', () => {
  test('asks the API once for the same organisation and year in one request', async () => {
    const getComplianceDeclarations = vi
      .fn()
      .mockResolvedValue({ complianceDeclarations: [{ id: 'd-1' }] })
    const request = {
      params: { organisationId: 'org-uuid-1' },
      query: { year: 2026 },
      app: {},
      server: { app: { wasteObligationsApi: { getComplianceDeclarations } } }
    }

    const first = await declarations.method(request)
    const second = await declarations.method(request)

    expect(first).toEqual([{ id: 'd-1' }])
    expect(second).toBe(first)
    expect(getComplianceDeclarations).toHaveBeenCalledTimes(1)
  })

  test('asks again for another year', async () => {
    const getComplianceDeclarations = vi
      .fn()
      .mockResolvedValue({ complianceDeclarations: [] })
    const request = {
      params: { organisationId: 'org-uuid-1' },
      query: { year: 2026 },
      app: {},
      server: { app: { wasteObligationsApi: { getComplianceDeclarations } } }
    }

    await declarations.method(request)
    request.query = { year: 2027 }
    await declarations.method(request)

    expect(getComplianceDeclarations).toHaveBeenCalledTimes(2)
  })

  test('returns bad implementation and logs when declarations API throws', async () => {
    const err = new Error('upstream unavailable')
    const getComplianceDeclarations = vi.fn().mockRejectedValue(err)
    const request = {
      params: { organisationId: 'org-uuid-2' },
      query: { year: 2025 },
      app: { traceId: null },
      logger: { warn: vi.fn(), error: vi.fn() },
      server: { app: { wasteObligationsApi: { getComplianceDeclarations } } }
    }

    try {
      await declarations.method(request)
      expect.fail('Expected impl to throw')
    } catch (error) {
      expect(Boom.isBoom(error)).toBe(true)
      expect(error.output.statusCode).toBe(500)
    }

    expect(request.logger.warn).toHaveBeenCalledWith(
      { err },
      'Failed to load compliance declarations: organisationId=org-uuid-2, year=2025'
    )
  })
})
