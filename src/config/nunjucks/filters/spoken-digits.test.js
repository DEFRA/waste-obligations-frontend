import { spokenDigits } from './spoken-digits.js'

describe('spokenDigits', () => {
  test('shows the number as written and hides it from screen readers', () => {
    const html = String(spokenDigits('EX2069'))

    expect(html).toContain('<span aria-hidden="true">EX2069</span>')
  })

  test('adds a visually hidden copy with each digit separated', () => {
    const html = String(spokenDigits('EX2069'))

    expect(html).toContain(
      '<span class="govuk-visually-hidden app-spoken-digits">EX 2 0 6 9</span>'
    )
  })

  test('keeps hyphens and separates digits in mixed numbers', () => {
    const html = String(spokenDigits('ABC-12-34'))

    expect(html).toContain('>ABC- 1 2 - 3 4<')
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
})
