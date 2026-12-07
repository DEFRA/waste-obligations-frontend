import { describe, expect, test, vi } from 'vitest'

import { config } from '#/config/config.js'
import { RedisCacheValidationError } from '#/server/common/helpers/validate-redis-cache.js'

import {
  buildStatementSubmitCacheKey,
  formatOrganisationAddress,
  formatSchemeOperatorName,
  readStatementSubmitCacheRaw,
  resolveOperatorOrganisationNumber,
  writeStatementSubmitCache
} from './utils.js'

const schemeId = 'd93376e3-0681-46be-aeb4-7450a2e784d8'
const operatorOrganisationId = 'b6f76437-65b6-4ed2-a7d5-c50e9af76201'
const userId = 'e72be574-8b5b-4836-af47-dd7e0c0d1d87'

function validCachePayload(overrides = {}) {
  return {
    organisation: {
      id: schemeId,
      name: 'Compliance Scheme Ltd',
      address: {
        addressLine1: '1 High Street',
        town: 'Bristol',
        postcode: 'BS1 1AA'
      },
      registrations: [
        {
          type: 'COMPLIANCE_SCHEME',
          status: 'REGISTERED',
          registrationYear: 2026,
          updated: '2026-05-18T11:20:00Z'
        }
      ]
    },
    schemeId,
    obligationYear: 2026,
    obligations: [
      {
        material: 'Plastic',
        recyclingTarget: 0.75,
        tonnages: {
          material: 100,
          awaitingAcceptance: 0,
          accepted: 100,
          outstanding: 0,
          obligated: 75
        },
        status: 'Met'
      }
    ],
    obligationStatus: 'Met',
    regulatorName: 'Environment Agency',
    regulatorEmail: 'packagingproducers@environment-agency.gov.uk',
    organisationNumber: '100003',
    ...overrides
  }
}

describe('buildStatementSubmitCacheKey', () => {
  test('builds a namespaced cache key', () => {
    expect(buildStatementSubmitCacheKey(userId, schemeId, 2026)).toBe(
      `compliance-statement-submit:${userId}:${schemeId}:2026`
    )
  })
})

describe('formatSchemeOperatorName', () => {
  test('returns the organisation name, not the trading name', () => {
    expect(
      formatSchemeOperatorName({
        name: 'Scheme Parent Ltd',
        tradingName: 'Scheme Trading Name'
      })
    ).toBe('Scheme Parent Ltd')
  })

  test.each([null, undefined, {}])(
    'returns empty string for %s',
    (organisation) => {
      expect(formatSchemeOperatorName(organisation)).toBe('')
    }
  )
})

describe('formatOrganisationAddress', () => {
  test('joins structured address fields', () => {
    expect(
      formatOrganisationAddress(validCachePayload().organisation.address)
    ).toBe('1 High Street, Bristol, BS1 1AA')
  })
})

describe('resolveOperatorOrganisationNumber', () => {
  test('returns empty string when operator organisation id is missing', () => {
    const request = {
      pre: {},
      yar: {
        get: () => ({
          organisations: [
            { id: operatorOrganisationId, organisationNumber: '100003' }
          ]
        })
      }
    }

    expect(resolveOperatorOrganisationNumber(request)).toBe('')
  })

  test('returns organisation number for the operator organisation', () => {
    const request = {
      pre: {
        currentComplianceScheme: {
          operatorOrganisationId
        }
      },
      yar: {
        get: () => ({
          organisations: [
            { id: operatorOrganisationId, organisationNumber: '100003' }
          ]
        })
      }
    }

    expect(resolveOperatorOrganisationNumber(request)).toBe('100003')
  })

  test.each([
    ['the user is missing', undefined],
    ['the user has no matching organisation', { organisations: [] }],
    [
      'the organisation has no number',
      { organisations: [{ id: operatorOrganisationId }] }
    ]
  ])('returns empty string when %s', (_, user) => {
    const request = {
      pre: { currentComplianceScheme: { operatorOrganisationId } },
      yar: { get: () => user }
    }

    expect(resolveOperatorOrganisationNumber(request)).toBe('')
  })
})

describe('writeStatementSubmitCache', () => {
  test('validates and writes JSON to Redis', async () => {
    const cacheClient = { set: vi.fn().mockResolvedValue('OK') }
    const payload = validCachePayload()

    await writeStatementSubmitCache(cacheClient, 'cache-key', payload)

    expect(cacheClient.set).toHaveBeenCalledWith(
      'cache-key',
      expect.any(String),
      'PX',
      config.get('redis.cacheTtlMs')
    )
    expect(JSON.parse(cacheClient.set.mock.calls[0][1])).toMatchObject({
      schemeId,
      obligationYear: 2026
    })
  })

  test('rejects invalid payload before writing to Redis', async () => {
    const cacheClient = { set: vi.fn() }

    await expect(
      writeStatementSubmitCache(cacheClient, 'cache-key', {
        schemeId: 'not-a-guid'
      })
    ).rejects.toBeInstanceOf(RedisCacheValidationError)
    expect(cacheClient.set).not.toHaveBeenCalled()
  })
})

describe('readStatementSubmitCacheRaw', () => {
  test.each([
    ['missing', null],
    ['empty', '']
  ])('returns null when cache entry is %s', async (_, raw) => {
    const cacheClient = { get: vi.fn().mockResolvedValue(raw) }

    await expect(
      readStatementSubmitCacheRaw(cacheClient, 'cache-key')
    ).resolves.toBeNull()
  })

  test('returns validated payload when cache entry is valid', async () => {
    const payload = validCachePayload()
    const cacheClient = {
      get: vi.fn().mockResolvedValue(JSON.stringify(payload))
    }

    await expect(
      readStatementSubmitCacheRaw(cacheClient, 'cache-key')
    ).resolves.toMatchObject({
      schemeId,
      obligationStatus: 'Met'
    })
  })

  test('throws RedisCacheValidationError for invalid JSON', async () => {
    const cacheClient = { get: vi.fn().mockResolvedValue('{not-valid-json') }

    await expect(
      readStatementSubmitCacheRaw(cacheClient, 'cache-key')
    ).rejects.toMatchObject({
      name: 'RedisCacheValidationError',
      cacheLabel: 'statement-submit'
    })
  })

  test('throws RedisCacheValidationError when payload fails schema', async () => {
    const cacheClient = {
      get: vi
        .fn()
        .mockResolvedValue(
          JSON.stringify(validCachePayload({ obligationStatus: 'Pending' }))
        )
    }

    await expect(
      readStatementSubmitCacheRaw(cacheClient, 'cache-key')
    ).rejects.toBeInstanceOf(RedisCacheValidationError)
  })
})
