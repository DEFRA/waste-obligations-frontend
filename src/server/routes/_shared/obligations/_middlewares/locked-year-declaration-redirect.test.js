import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { buildLockedYearDeclarationRedirect } from './locked-year-declaration-redirect.js'

const submitted = { id: 'd-1', obligationYear: 2026, status: 'Submitted' }

describe('buildLockedYearDeclarationRedirect', () => {
  const rule = buildLockedYearDeclarationRedirect({
    paramKey: 'organisationId',
    declarationViewUrl: (id, locale, declarationId) =>
      `/view/${id}/${locale}/${declarationId}`
  })

  function run({ year = 2026, declarations = [submitted], lang } = {}) {
    const takeover = vi.fn(() => 'taken over')
    const h = {
      continue: 'continue',
      redirect: vi.fn(() => ({ takeover }))
    }
    const result = rule.method(
      {
        params: { organisationId: 'o-1' },
        query: { year, ...(lang && { lang }) },
        headers: {},
        yar: { get: () => null, set: () => {} },
        pre: { declarations }
      },
      h
    )

    return { h, result }
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2027-02-01T12:00:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  test('redirects a year past its deadline to the submitted declaration', () => {
    const { h, result } = run()

    expect(h.redirect).toHaveBeenCalledWith('/view/o-1/en/d-1')
    expect(result).toBe('taken over')
  })

  test('treats an accepted declaration as submitted', () => {
    const { h } = run({ declarations: [{ ...submitted, status: 'Accepted' }] })

    expect(h.redirect).toHaveBeenCalledWith('/view/o-1/en/d-1')
  })

  test.each([
    ['none', []],
    ['cancelled', [{ ...submitted, status: 'Cancelled' }]],
    ['for another year', [{ ...submitted, obligationYear: 2027 }]]
  ])('carries on to the page when the declaration is %s', (_, declarations) => {
    const { h, result } = run({ declarations })

    expect(h.redirect).not.toHaveBeenCalled()
    expect(result).toBe('continue')
  })

  test('carries on to the page before the deadline has passed', () => {
    vi.setSystemTime(new Date('2027-01-31T12:00:00Z'))

    const { h, result } = run()

    expect(h.redirect).not.toHaveBeenCalled()
    expect(result).toBe('continue')
  })

  test('carries on to the page for 2025, which has its own record page', () => {
    const { h, result } = run({
      year: 2025,
      declarations: [{ ...submitted, obligationYear: 2025 }]
    })

    expect(h.redirect).not.toHaveBeenCalled()
    expect(result).toBe('continue')
  })
})
