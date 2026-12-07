import { buildLanguageSwitcherUrls } from './build-language-switcher.js'

describe('#buildLanguageSwitcherUrls', () => {
  test('builds English and Welsh links preserving the current path', () => {
    expect(
      buildLanguageSwitcherUrls({
        path: '/producer/org-1/compliance/certificate',
        url: { search: '?year=2026' }
      })
    ).toEqual({
      en: '/producer/org-1/compliance/certificate?year=2026&lang=en',
      cy: '/producer/org-1/compliance/certificate?year=2026&lang=cy'
    })
  })

  test('defaults to root path and lang-only query when request is absent', () => {
    expect(buildLanguageSwitcherUrls()).toEqual({
      en: '/?lang=en',
      cy: '/?lang=cy'
    })
  })

  test('builds lang-only links when the current URL has no query string', () => {
    expect(
      buildLanguageSwitcherUrls({
        path: '/producer/org-1/compliance/certificate',
        url: { search: '' }
      })
    ).toEqual({
      en: '/producer/org-1/compliance/certificate?lang=en',
      cy: '/producer/org-1/compliance/certificate?lang=cy'
    })
  })

  test('prefixes links for a reverse proxy', () => {
    expect(
      buildLanguageSwitcherUrls({
        path: '/signed-out',
        url: { search: '' },
        headers: { 'x-forwarded-prefix': '/manage-recycling-obligations' }
      })
    ).toEqual({
      en: '/manage-recycling-obligations/signed-out?lang=en',
      cy: '/manage-recycling-obligations/signed-out?lang=cy'
    })
  })

  test.each([
    ['two slashes', '//example.com', '/example.com'],
    ['two slashes and a path', '//example.com/sign-in', '/example.com/sign-in'],
    ['a backslash after the slash', '/\\example.com', '/example.com'],
    ['mixed slashes', '//\\/example.com', '/example.com']
  ])(
    'keeps links in this service for a path starting with %s',
    (_label, path, localPath) => {
      expect(
        buildLanguageSwitcherUrls({ path, url: { search: '?year=2026' } })
      ).toEqual({
        en: `${localPath}?year=2026&lang=en`,
        cy: `${localPath}?year=2026&lang=cy`
      })
    }
  )

  test('keeps the reverse proxy prefix on a path starting with two slashes', () => {
    expect(
      buildLanguageSwitcherUrls({
        path: '//example.com',
        url: { search: '' },
        headers: { 'x-forwarded-prefix': '/manage-recycling-obligations' }
      })
    ).toEqual({
      en: '/manage-recycling-obligations/example.com?lang=en',
      cy: '/manage-recycling-obligations/example.com?lang=cy'
    })
  })
})
