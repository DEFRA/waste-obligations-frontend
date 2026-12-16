import { describe, expect, test, vi } from 'vitest'

import { ApiError } from '#/server/services/base/api-error.js'
import { loadPrnsForObligationYear } from './load-prns-for-obligation-year.js'

const prn = (id, obligationYear) => ({ id, obligationYear })

describe('loadPrnsForObligationYear', () => {
  test('returns only the PRNs for the obligation year, in any status', async () => {
    const api = {
      getOrganisationPrns: vi.fn().mockResolvedValue({
        prns: [prn('a', 2025), prn('b', 2026), prn('c', 2025)],
        total: 3,
        page: 1,
        pageSize: 500
      })
    }

    const result = await loadPrnsForObligationYear(api, 'org', 2025)

    expect(result.map((item) => item.id)).toEqual(['a', 'c'])
    expect(api.getOrganisationPrns).toHaveBeenCalledWith('org', {
      obligationYear: 2025,
      page: 1,
      pageSize: 500
    })
  })

  test('reads every page and keeps a repeated PRN once', async () => {
    const first = Array.from({ length: 500 }, (_, i) => prn(`p${i}`, 2025))
    const api = {
      getOrganisationPrns: vi
        .fn()
        .mockResolvedValueOnce({ prns: first, total: 502 })
        .mockResolvedValueOnce({
          prns: [prn('p99', 2025), prn('q1', 2025), prn('q2', 2024)],
          total: 502
        })
    }

    const result = await loadPrnsForObligationYear(api, 'org', 2025)

    expect(api.getOrganisationPrns).toHaveBeenCalledTimes(2)
    expect(api.getOrganisationPrns).toHaveBeenLastCalledWith('org', {
      obligationYear: 2025,
      page: 2,
      pageSize: 500
    })
    expect(result).toHaveLength(501)
  })

  test('uses smaller pages throughout when an older API rejects page size', async () => {
    const error = new ApiError({
      status: 400,
      errors: { PageSize: ['max 100'] }
    })
    const getOrganisationPrns = vi
      .fn()
      .mockRejectedValueOnce(error)
      .mockResolvedValueOnce({
        prns: Array.from({ length: 100 }, (_, i) => prn(String(i), 2025)),
        total: 101
      })
      .mockResolvedValueOnce({ prns: [prn('last', 2025)], total: 101 })
    const result = await loadPrnsForObligationYear(
      { getOrganisationPrns },
      'org',
      2025
    )
    expect(result).toHaveLength(101)
    expect(
      getOrganisationPrns.mock.calls.map(([, { page, pageSize }]) => [
        page,
        pageSize
      ])
    ).toEqual([
      [1, 500],
      [1, 100],
      [2, 100]
    ])
  })

  test.each([
    new ApiError({ status: 400, errors: { ObligationYear: ['invalid'] } }),
    new ApiError({ status: 500 }),
    new Error('offline')
  ])('propagates other errors without retrying', async (error) => {
    const getOrganisationPrns = vi.fn().mockRejectedValue(error)
    await expect(
      loadPrnsForObligationYear({ getOrganisationPrns }, 'org', 2025)
    ).rejects.toBe(error)
    expect(getOrganisationPrns).toHaveBeenCalledTimes(1)
  })

  test('does not switch sizes halfway through an export', async () => {
    const error = new ApiError({
      status: 400,
      errors: { PageSize: ['max 100'] }
    })
    const getOrganisationPrns = vi
      .fn()
      .mockResolvedValueOnce({ prns: [prn('1', 2025)], total: 501 })
      .mockRejectedValue(error)
    await expect(
      loadPrnsForObligationYear({ getOrganisationPrns }, 'org', 2025)
    ).rejects.toBe(error)
    expect(getOrganisationPrns).toHaveBeenCalledTimes(2)
  })

  test('limits concurrent reads and preserves page order for a 4,800-row export', async () => {
    const pending = new Map()
    const getOrganisationPrns = vi.fn((id, { page }) => {
      const result = { prns: [prn(String(page), 2026)], total: 4800 }
      if (page === 1) return Promise.resolve(result)
      return new Promise((resolve) => pending.set(page, () => resolve(result)))
    })
    const download = loadPrnsForObligationYear(
      { getOrganisationPrns },
      'org',
      2026
    )
    for (const start of [2, 5, 8]) {
      await vi.waitFor(() => expect(pending.size).toBe(3))
      expect([...pending.keys()]).toEqual([start, start + 1, start + 2])
      for (const finish of [...pending.values()].reverse()) finish()
      pending.clear()
    }
    expect((await download).map(({ id }) => id)).toEqual(
      Array.from({ length: 10 }, (_, index) => String(index + 1))
    )
  })

  test('stops on an empty page even if the total says there is more', async () => {
    const api = {
      getOrganisationPrns: vi.fn().mockResolvedValue({ prns: [], total: 500 })
    }

    expect(await loadPrnsForObligationYear(api, 'org', 2025)).toEqual([])
    expect(api.getOrganisationPrns).toHaveBeenCalledTimes(1)
  })
})
