import { describe, expect, test } from 'vitest'

import { govUkLink } from './gov-uk-link.js'

const URL_EN = 'https://www.gov.uk/guidance/privacy-policy'

describe('govUkLink', () => {
  test('opens the Welsh page for a Welsh user', () => {
    expect(govUkLink(URL_EN, { locale: 'cy' })).toBe(`${URL_EN}.cy`)
  })

  test('keeps the configured address for an English user', () => {
    expect(govUkLink(URL_EN, { locale: 'en' })).toBe(URL_EN)
  })

  test('keeps the configured address for a language the service does not offer', () => {
    expect(govUkLink(URL_EN, { locale: 'fr' })).toBe(URL_EN)
  })

  test('puts the language on the page path, ahead of any query', () => {
    expect(govUkLink(`${URL_EN}?step=1#top`, { locale: 'cy' })).toBe(
      `${URL_EN}.cy?step=1#top`
    )
  })

  test('ignores a slash at the end of the configured address', () => {
    expect(govUkLink(`${URL_EN}/`, { locale: 'cy' })).toBe(`${URL_EN}.cy`)
  })

  test('does not add the language twice', () => {
    expect(govUkLink(`${URL_EN}.cy`, { locale: 'cy' })).toBe(`${URL_EN}.cy`)
  })

  test.each(['', undefined, 'not-a-url'])(
    'leaves %j unchanged, as there is no page to translate',
    (value) => {
      expect(govUkLink(value, { locale: 'cy' })).toBe(value)
    }
  )
})
