import { describe, expect, test, vi } from 'vitest'

import { complianceSchemeName } from './compliance-scheme-name.js'

function buildRequest({ tradingName, schemeName } = {}) {
  return {
    params: { schemeId: 'scheme-1' },
    logger: { warn: vi.fn() },
    pre: {
      organisation: { name: 'Operator Ltd', tradingName },
      currentComplianceScheme: { scheme: { name: schemeName } }
    }
  }
}

describe('complianceSchemeName', () => {
  test('uses the trading name, without a warning', () => {
    const request = buildRequest({
      tradingName: 'Green Trading',
      schemeName: 'Green Scheme'
    })

    expect(complianceSchemeName(request)).toBe('Green Trading')
    expect(request.logger.warn).not.toHaveBeenCalled()
  })

  test.each([undefined, null, ''])(
    'falls back to the scheme record and warns when the trading name is %j',
    (tradingName) => {
      const request = buildRequest({ tradingName, schemeName: 'Green Scheme' })

      expect(complianceSchemeName(request)).toBe('Green Scheme')
      expect(request.logger.warn).toHaveBeenCalledWith(
        'Compliance scheme has no trading name: schemeId=scheme-1'
      )
    }
  )

  test.each([undefined, ''])(
    'falls back to the operator name when the scheme record name is %j',
    (schemeName) => {
      expect(complianceSchemeName(buildRequest({ schemeName }))).toBe(
        'Operator Ltd'
      )
    }
  )
})
