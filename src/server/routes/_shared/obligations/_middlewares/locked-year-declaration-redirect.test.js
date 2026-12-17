import { organisation } from '#/server/common/routes/middleware/organisation.js'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { declarations } from '#/server/routes/_shared/compliance/_middlewares/declarations.js'
import { buildLockedYearDeclarationRedirect } from './locked-year-declaration-redirect.js'

vi.mock(
  '#/server/routes/_shared/compliance/_middlewares/declarations.js',
  () => ({
    declarations: { method: vi.fn() }
  })
)

vi.mock('#/server/common/routes/middleware/organisation.js', () => ({
  organisation: { method: vi.fn() }
}))

const submitted = { id: 'd-1', obligationYear: 2026, status: 'Submitted' }

describe('buildLockedYearDeclarationRedirect', () => {
  const rule = buildLockedYearDeclarationRedirect({
    paramKey: 'organisationId',
    declarationViewUrl: (id, locale, declarationId) =>
      `/view/${id}/${locale}/${declarationId}`
  })

  async function run({
    year = 2026,
    declarations: loaded = [submitted],
    lang
  } = {}) {
    declarations.method.mockResolvedValue(loaded)
    const takeover = vi.fn(() => 'taken over')
    const h = {
      continue: 'continue',
      redirect: vi.fn(() => ({ takeover }))
    }
    const result = await rule.method(
      {
        params: { organisationId: 'o-1' },
        query: { year, ...(lang && { lang }) },
        app: {},
        headers: {},
        yar: { get: () => null, set: () => {} }
      },
      h
    )

    return { h, result }
  }

  beforeEach(() => {
    organisation.method.mockReset()
    declarations.method.mockReset()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2027-02-01T12:00:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  test('redirects a year past its deadline to the submitted declaration', async () => {
    const { h, result } = await run()

    expect(h.redirect).toHaveBeenCalledWith('/view/o-1/en/d-1')
    expect(result).toBe('taken over')
  })

  test('checks the organisation before redirecting', async () => {
    organisation.method.mockRejectedValueOnce(new Error('Missing organisation'))
    await expect(run()).rejects.toThrow('Missing organisation')
    expect(declarations.method).not.toHaveBeenCalled()
  })

  test('treats an accepted declaration as submitted', async () => {
    const { h } = await run({
      declarations: [{ ...submitted, status: 'Accepted' }]
    })

    expect(h.redirect).toHaveBeenCalledWith('/view/o-1/en/d-1')
  })

  test.each([
    ['none', []],
    ['cancelled', [{ ...submitted, status: 'Cancelled' }]],
    ['for another year', [{ ...submitted, obligationYear: 2027 }]]
  ])(
    'carries on to the page when the declaration is %s',
    async (_, declarations) => {
      const { h, result } = await run({ declarations })

      expect(h.redirect).not.toHaveBeenCalled()
      expect(result).toBe('continue')
    }
  )

  test('carries on to the page before the deadline has passed', async () => {
    vi.setSystemTime(new Date('2027-01-31T12:00:00Z'))

    const { h, result } = await run()

    expect(h.redirect).not.toHaveBeenCalled()
    expect(result).toBe('continue')
    expect(declarations.method).not.toHaveBeenCalled()
  })

  test('carries on to the page for 2025, which has its own record page', async () => {
    const { h, result } = await run({
      year: 2025,
      declarations: [{ ...submitted, obligationYear: 2025 }]
    })

    expect(h.redirect).not.toHaveBeenCalled()
    expect(result).toBe('continue')
  })
})
