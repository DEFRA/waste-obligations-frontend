import { describe, expect, test } from 'vitest'

import { complianceSchemeName } from './compliance-scheme-name.js'

function buildRequest(scheme) {
  return {
    pre: {
      organisation: { name: 'Operator Ltd' },
      currentComplianceScheme: { scheme }
    }
  }
}

describe('complianceSchemeName', () => {
  test('uses the name on the compliance scheme record', () => {
    expect(complianceSchemeName(buildRequest({ name: 'Green Scheme' }))).toBe(
      'Green Scheme'
    )
  })

  test('falls back to the organisation name when the record has none', () => {
    expect(complianceSchemeName(buildRequest({}))).toBe('Operator Ltd')
  })

  test('falls back to the organisation name when the record has an empty one', () => {
    expect(complianceSchemeName(buildRequest({ name: '' }))).toBe(
      'Operator Ltd'
    )
  })
})
