import {
  escapeHtml,
  separateCharacters,
  spokenDescription,
  spokenDigits
} from './spoken-digits.js'

describe('spokenDigits', () => {
  test('shows the number as written and hides it from screen readers', () => {
    const html = String(spokenDigits('EX2069'))

    expect(html).toContain('<span aria-hidden="true">EX2069</span>')
  })

  test('adds a copy with each letter and digit separated for screen readers', () => {
    const html = String(spokenDigits('EX2069'))

    expect(html).toContain(
      '<span class="app-spoken-digits"> E X 2 0 6 9</span>'
    )
  })

  test('wraps both copies so the separated copy can sit over the number as written', () => {
    expect(String(spokenDigits('EX2069'))).toBe(
      '<span class="app-spoken-number">' +
        '<span aria-hidden="true">EX2069</span>' +
        '<span class="app-spoken-digits"> E X 2 0 6 9</span>' +
        '</span>'
    )
  })

  test('does not shrink the separated copy to a hidden 1px box, which VoiceOver in Chrome steps over', () => {
    expect(String(spokenDigits('EX2069'))).not.toContain(
      'govuk-visually-hidden'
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
      '</span><span class="app-spoken-digits"> E X 2 0 6 9</span>'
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

describe('spokenDescription', () => {
  test('renders the separated copy under the id, hidden on its own', () => {
    expect(String(spokenDescription('PRN1', 'spoken-1'))).toBe(
      '<span id="spoken-1" class="govuk-visually-hidden app-spoken-digits" aria-hidden="true"> P R N 1</span>'
    )
  })

  test('escapes the id and the value', () => {
    const html = String(spokenDescription('<b>', '"x'))

    expect(html).toContain('id="&quot;x"')
    expect(html).not.toContain('<b>')
  })

  test.each([null, undefined])('renders an empty copy for %s', (value) => {
    expect(String(spokenDescription(value, 'spoken-1'))).toContain('> </span>')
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
