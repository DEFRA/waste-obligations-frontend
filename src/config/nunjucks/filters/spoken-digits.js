import nunjucks from 'nunjucks'

const escapeMap = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
}

export function escapeHtml(value) {
  return String(value).replaceAll(
    /[&<>"']/g,
    (character) => escapeMap[character]
  )
}

/**
 * Puts a space around every letter and digit. Punctuation is kept, and runs of
 * whitespace become one space; this only affects the spoken copy of a number.
 * @param {string} value
 * @returns {string}
 */
export function separateCharacters(value) {
  return value
    .replaceAll(/[\p{L}\p{N}]/gu, ' $& ')
    .replaceAll(/\s+/g, ' ')
    .trim()
}

/**
 * The separated copy of a number for a control to point at with `aria-describedby`,
 * so the control keeps the number as written for its name and voice control can
 * match it. Hidden from assistive technology on its own so it is not read twice.
 * @param {string | number | null | undefined} value
 * @param {string} id
 * @returns {import('nunjucks').runtime.SafeString}
 */
export function spokenDescription(value, id) {
  const text = separateCharacters(String(value ?? ''))

  return nunjucks.runtime.markSafe(
    `<span id="${escapeHtml(id)}" class="govuk-visually-hidden app-spoken-digits" aria-hidden="true"> ${escapeHtml(text)}</span>`
  )
}

/**
 * Renders a reference number so screen readers read it letter by letter and digit
 * by digit rather than as a word or one large number. Sighted users see the number as written; assistive
 * technology gets a visually hidden copy with every letter and digit separated. The hidden copy starts
 * with a space, so the two copies stay apart when the stylesheet does not load; the space takes no
 * room on screen because the copy is out of the layout.
 * @param {string | number | null | undefined} value
 * @returns {import('nunjucks').runtime.SafeString}
 */
export function spokenDigits(value) {
  if (value === null || value === undefined || value === '') {
    return nunjucks.runtime.markSafe('')
  }

  const text = String(value)

  return nunjucks.runtime.markSafe(
    `<span aria-hidden="true">${escapeHtml(text)}</span>` +
      `<span class="govuk-visually-hidden app-spoken-digits"> ${escapeHtml(separateCharacters(text))}</span>`
  )
}
