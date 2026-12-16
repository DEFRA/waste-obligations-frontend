import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { buildLockedYearPreviousYearRedirect } from './locked-year-previous-year-redirect.js'

const id = 'b6f76437-65b6-4ed2-a7d5-c50e9af76201'

describe('buildLockedYearPreviousYearRedirect', () => {
  const rule = buildLockedYearPreviousYearRedirect({
    paramKey: 'organisationId',
    previousYearPath: (orgId, year) =>
      `/producer/${orgId}/obligations/previous-year?year=${year}`
  })

  function run(year, query = {}) {
    const takeover = vi.fn(() => 'taken over')
    const h = {
      continue: Symbol('continue'),
      redirect: vi.fn(() => ({ takeover }))
    }

    return {
      h,
      result: rule.method(
        { params: { organisationId: id }, query: { year, ...query } },
        h
      )
    }
  }

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2027-02-01T12:00:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  test('sends a year whose deadline has passed to the previous year page', () => {
    const { h, result } = run(2026)

    expect(result).toBe('taken over')
    expect(h.redirect).toHaveBeenCalledWith(
      `/producer/${id}/obligations/previous-year?year=2026`
    )
  })

  test('keeps the Welsh language on the redirect', () => {
    const { h } = run(2026, { lang: 'cy' })

    expect(h.redirect).toHaveBeenCalledWith(
      `/producer/${id}/obligations/previous-year?year=2026&lang=cy`
    )
  })

  test('lets the current year carry on', () => {
    const { h, result } = run(2027)

    expect(result).toBe(h.continue)
    expect(h.redirect).not.toHaveBeenCalled()
  })

  test('lets the compliance record year carry on, as it has its own page', () => {
    const { h, result } = run(2025)

    expect(result).toBe(h.continue)
    expect(h.redirect).not.toHaveBeenCalled()
  })
})
