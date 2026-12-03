import { beforeEach, describe, expect, test, vi } from 'vitest'

import { resolveBackLinkHref } from '#/server/common/helpers/navigation/back-link.js'
import { packagingPrnSearchUrl } from '#/server/common/helpers/packaging-prn-search-url.js'
import { prnPageBackLink } from './prn-back-link.js'

vi.mock('#/server/common/helpers/navigation/back-link.js', () => ({
  resolveBackLinkHref: vi.fn(() => '/came-from')
}))
vi.mock('#/server/common/helpers/packaging-prn-search-url.js', () => ({
  packagingPrnSearchUrl: vi.fn(() => 'https://packaging.example/search')
}))

const fallbackUrl = '/producer/org-1/prns?year=2026'

describe('prnPageBackLink', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  test('goes to the Packaging search for the year when the note was opened from it', () => {
    const request = { query: { year: 2026, from: 'search' } }

    expect(prnPageBackLink(request, { year: 2026, fallbackUrl })).toBe(
      'https://packaging.example/search'
    )
    expect(packagingPrnSearchUrl).toHaveBeenCalledWith(request, {
      year: 2026,
      returnHere: false
    })
    expect(resolveBackLinkHref).not.toHaveBeenCalled()
  })

  test.each([
    ['no from', { year: 2026 }],
    ['another from', { year: 2026, from: 'list' }]
  ])('goes where the user came from, or the list, with %s', (_label, query) => {
    const request = { query }

    expect(prnPageBackLink(request, { year: 2026, fallbackUrl })).toBe(
      '/came-from'
    )
    expect(resolveBackLinkHref).toHaveBeenCalledWith(request, { fallbackUrl })
    expect(packagingPrnSearchUrl).not.toHaveBeenCalled()
  })
})
