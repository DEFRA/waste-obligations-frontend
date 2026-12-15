import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { buildPreviousYearYearRule } from './previous-year-year-rule.js'

const id = 'b6f76437-65b6-4ed2-a7d5-c50e9af76201'

describe('buildPreviousYearYearRule', () => {
  const rule = buildPreviousYearYearRule({
    paramKey: 'organisationId',
    compliancePath: (orgId, year) =>
      `/producer/${orgId}/compliance-record?year=${year}`
  })

  function run(year) {
    const takeover = vi.fn(() => 'taken over')
    const h = {
      continue: Symbol('continue'),
      redirect: vi.fn(() => ({ takeover }))
    }

    return {
      h,
      call: () =>
        rule.method({ params: { organisationId: id }, query: { year } }, h)
    }
  }

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2027-02-01T12:00:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  test.each([1900, 2020, 2025])(
    'sends the year %i to the 2025 compliance record page',
    (year) => {
      const { h, call } = run(year)

      expect(call()).toBe('taken over')
      expect(h.redirect).toHaveBeenCalledWith(
        `/producer/${id}/compliance-record?year=2025`
      )
    }
  )

  test.each([2026, 2027])('lets the offered year %i carry on', (year) => {
    const { h, call } = run(year)

    expect(call()).toBe(h.continue)
    expect(h.redirect).not.toHaveBeenCalled()
  })

  test.each([2028, 2100])(
    'finds no page for the year %i, beyond those offered',
    (year) => {
      const { h, call } = run(year)

      expect(call).toThrow(expect.objectContaining({ isBoom: true }))
      expect(() => call()).toThrow(
        expect.objectContaining({
          output: expect.objectContaining({ statusCode: 404 })
        })
      )
      expect(h.redirect).not.toHaveBeenCalled()
    }
  )
})
