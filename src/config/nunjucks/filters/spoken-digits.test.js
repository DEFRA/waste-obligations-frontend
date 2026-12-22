import {
  escapeHtml,
  separateCharacters,
  spokenDigits
} from './spoken-digits.js'

describe('spokenDigits', () => {
  test('shows the number as written and hides it from screen readers', () => {
    const html = String(spokenDigits('EX2069'))

    expect(html).toContain('<span aria-hidden="true">EX2069</span>')
  })

  test('adds a visually hidden copy with each letter and digit separated', () => {
    const html = String(spokenDigits('EX2069'))

    expect(html).toContain(
      '<span class="govuk-visually-hidden app-spoken-digits"> E X 2 0 6 9</span>'
    )
  })

  test('keeps hyphens and separates letters and digits in mixed numbers', () => {
    const html = String(spokenDigits('ABC-12-34'))

    expect(html).toContain('> A B C - 1 2 - 3 4<')
  })

  test('escapes markup in the value', () => {
    const html = String(spokenDigits('<b>1</b>'))

    expect(html).not.toContain('<b>')
    expect(html).toContain('&lt;b&gt;')
  })

  test.each([null, undefined, ''])('renders nothing for %s', (value) => {
    expect(String(spokenDigits(value))).toBe('')
  })

  test('accepts a numeric value', () => {
    expect(String(spokenDigits(42))).toContain('4 2')
  })

  test('starts the hidden copy with a space so the two copies stay apart without the stylesheet', () => {
    const html = String(spokenDigits('EX2069'))

    expect(html).toContain(
      '</span><span class="govuk-visually-hidden app-spoken-digits"> E X 2 0 6 9</span>'
    )
  })
})

describe('separateCharacters', () => {
  test.each([
    ['PRN 001/A', 'P R N 0 0 1 / A'],
    ['AB.12', 'A B . 1 2'],
    ['  AB \t\n 12  ', 'A B 1 2'],
    ['\u{1D538}1', '\u{1D538} 1']
  ])('separates %j as %j', (value, expected) => {
    expect(separateCharacters(value)).toBe(expected)
  })
})

describe('escapeHtml', () => {
  test('escapes markup characters, including quotes', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe(
      '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;'
    )
  })

  test('accepts a number', () => {
    expect(escapeHtml(123)).toBe('123')
  })
})
