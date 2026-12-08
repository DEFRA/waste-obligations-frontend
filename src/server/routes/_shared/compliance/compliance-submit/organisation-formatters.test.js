import { describe, expect, test } from 'vitest'

import {
  formatComplianceSchemeDisplayName,
  formatOrganisationAddress,
  formatOrganisationName,
  formatSchemeOperatorName,
  formatStatementSchemeName
} from './organisation-formatters.js'

describe('formatOrganisationAddress', () => {
  test('returns empty string for null address', () => {
    expect(formatOrganisationAddress(null)).toBe('')
  })

  test('trims a string address', () => {
    expect(formatOrganisationAddress('  10 High Street  ')).toBe(
      '10 High Street'
    )
  })

  test('joins structured address fields', () => {
    expect(
      formatOrganisationAddress({
        addressLine1: '1 The Street',
        town: 'Cardiff',
        postcode: 'CF10 1AA'
      })
    ).toBe('1 The Street, Cardiff, CF10 1AA')
  })
})

describe('formatOrganisationName', () => {
  test('returns organisation name for large producer', () => {
    expect(
      formatOrganisationName(
        {
          name: 'Direct Producer Ltd',
          registrations: [
            {
              type: 'LARGE_PRODUCER',
              status: 'REGISTERED',
              registrationYear: 2026,
              updated: '2026-05-18T11:20:00Z'
            }
          ]
        },
        2026
      )
    ).toBe('Direct Producer Ltd')
  })

  test('returns trading name for compliance scheme', () => {
    expect(
      formatOrganisationName(
        {
          name: 'Scheme Parent Ltd',
          tradingName: 'Scheme Trading Name',
          registrations: [
            {
              type: 'COMPLIANCE_SCHEME',
              status: 'REGISTERED',
              registrationYear: 2026,
              updated: '2026-05-18T11:20:00Z'
            }
          ]
        },
        2026
      )
    ).toBe('Scheme Trading Name')
  })

  const registration = (overrides = {}) => ({
    type: 'COMPLIANCE_SCHEME',
    status: 'REGISTERED',
    registrationYear: 2026,
    updated: '2026-05-18T11:20:00Z',
    ...overrides
  })

  const scheme = (overrides = {}) => ({
    name: 'Operator Ltd',
    tradingName: 'Scheme Trading Name',
    registrations: [registration()],
    ...overrides
  })

  test.each([undefined, null, '', '   '])(
    'returns the organisation name when the trading name is %j',
    (tradingName) => {
      expect(formatOrganisationName(scheme({ tradingName }), 2026)).toBe(
        'Operator Ltd'
      )
    }
  )

  test.each([
    ['there are no registrations', []],
    ['the registrations are missing', undefined],
    [
      'only another year is registered',
      [registration({ registrationYear: 2025 })]
    ]
  ])('throws when %s', (_, registrations) => {
    expect(() =>
      formatOrganisationName(scheme({ registrations }), 2026)
    ).toThrow('No registration found, using year 2026')
  })

  test('prefers a registered registration over a newer one that is not', () => {
    const registrations = [
      registration({
        type: 'LARGE_PRODUCER',
        status: 'CANCELLED',
        updated: '2026-09-01T00:00:00Z'
      }),
      registration()
    ]

    expect(formatOrganisationName(scheme({ registrations }), 2026)).toBe(
      'Scheme Trading Name'
    )
  })

  test('uses the most recently updated of the registered registrations', () => {
    const registrations = [
      registration(),
      registration({ type: 'LARGE_PRODUCER', updated: '2026-09-01T00:00:00Z' })
    ]

    expect(formatOrganisationName(scheme({ registrations }), 2026)).toBe(
      'Operator Ltd'
    )
  })

  test('returns empty string when organisation is null', () => {
    expect(formatOrganisationName(null, 2026)).toBe('')
  })
})

describe('formatComplianceSchemeDisplayName', () => {
  const registration = (overrides = {}) => ({
    type: 'COMPLIANCE_SCHEME',
    status: 'REGISTERED',
    registrationYear: 2026,
    updated: '2026-05-18T11:20:00Z',
    ...overrides
  })

  const scheme = (overrides = {}) => ({
    name: 'Operator Ltd',
    tradingName: 'Scheme Trading Name',
    registrations: [registration()],
    ...overrides
  })

  test('returns the trading name for the year', () => {
    expect(
      formatComplianceSchemeDisplayName(scheme(), 2026, 'Scheme Record Name')
    ).toBe('Scheme Trading Name')
  })

  test.each([undefined, null, '', '   '])(
    'returns the compliance scheme record name when the trading name is %j',
    (tradingName) => {
      expect(
        formatComplianceSchemeDisplayName(
          scheme({ tradingName }),
          2026,
          'Scheme Record Name'
        )
      ).toBe('Scheme Record Name')
    }
  )

  test.each([
    ['there are no registrations', []],
    ['the registrations are missing', undefined],
    [
      'only another year is registered',
      [registration({ registrationYear: 2025 })]
    ]
  ])(
    'returns the compliance scheme record name when %s',
    (_, registrations) => {
      expect(
        formatComplianceSchemeDisplayName(
          scheme({ registrations }),
          2026,
          'Scheme Record Name'
        )
      ).toBe('Scheme Record Name')
    }
  )

  test.each([undefined, null, '', '   '])(
    'returns the organisation name when there is no trading name and the record name is %j',
    (schemeName) => {
      expect(
        formatComplianceSchemeDisplayName(
          scheme({ tradingName: '' }),
          2026,
          schemeName
        )
      ).toBe('Operator Ltd')
    }
  )

  test.each([
    ['is newer', {}],
    ['is registered when the scheme registration is not', { status: 'PENDING' }]
  ])(
    'returns the trading name when a producer registration for the year %s',
    (_, schemeOverrides) => {
      const registrations = [
        registration(schemeOverrides),
        registration({
          type: 'LARGE_PRODUCER',
          updated: '2026-09-01T00:00:00Z'
        })
      ]

      expect(
        formatComplianceSchemeDisplayName(
          scheme({ registrations }),
          2026,
          'Scheme Record Name'
        )
      ).toBe('Scheme Trading Name')
    }
  )

  test('returns the record name when the organisation is missing', () => {
    expect(
      formatComplianceSchemeDisplayName(null, 2026, 'Scheme Record Name')
    ).toBe('Scheme Record Name')
  })

  test('returns empty string when nothing names the scheme', () => {
    expect(formatComplianceSchemeDisplayName(null, 2026, undefined)).toBe('')
  })
})

describe('formatStatementSchemeName', () => {
  const registration = (overrides = {}) => ({
    type: 'COMPLIANCE_SCHEME',
    status: 'REGISTERED',
    registrationYear: 2026,
    updated: '2026-05-18T11:20:00Z',
    ...overrides
  })

  const scheme = (overrides = {}) => ({
    name: 'Operator Ltd',
    tradingName: 'Scheme Trading Name',
    registrations: [registration()],
    ...overrides
  })

  const name = (organisation) =>
    formatStatementSchemeName(organisation, 2026, 'Scheme Record Name')

  test('returns the trading name when a newer producer registration exists', () => {
    const registrations = [
      registration(),
      registration({ type: 'LARGE_PRODUCER', updated: '2026-09-01T00:00:00Z' })
    ]

    expect(name(scheme({ registrations }))).toBe('Scheme Trading Name')
  })

  test('returns the compliance scheme record name when there is no trading name', () => {
    expect(name(scheme({ tradingName: '' }))).toBe('Scheme Record Name')
  })

  test('throws when nothing is registered for the year', () => {
    expect(() => name(scheme({ registrations: [] }))).toThrow(
      'No registration found, using year 2026'
    )
  })
})

describe('formatSchemeOperatorName', () => {
  test('returns organisation name when present', () => {
    expect(formatSchemeOperatorName({ name: 'Operator Ltd' })).toBe(
      'Operator Ltd'
    )
  })

  test('returns empty string when organisation is missing', () => {
    expect(formatSchemeOperatorName(null)).toBe('')
    expect(formatSchemeOperatorName({})).toBe('')
  })
})
