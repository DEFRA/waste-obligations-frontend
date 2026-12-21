import nunjucks from 'nunjucks'

const escapeMap = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
}

function escapeHtml(value) {
  return value.replaceAll(/[&<>"']/g, (character) => escapeMap[character])
}

export function separateDigits(value) {
  return value.replaceAll(/\d/g, ' $& ').replaceAll(/\s+/g, ' ').trim()
}

/**
 * Renders a reference number so screen readers read it digit by digit rather
 * than as one large number. Sighted users see the number as written; assistive
 * technology gets a visually hidden copy with the digits separated.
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
      `<span class="govuk-visually-hidden app-spoken-digits">${escapeHtml(separateDigits(text))}</span>`
  )
}
