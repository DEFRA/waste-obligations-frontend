import { separateCharacters } from '../../src/config/nunjucks/filters/spoken-digits.js'

/**
 * The accessible name of a PRN, PERN or accreditation number. The visible number is hidden from assistive
 * technology and a copy with every letter and digit separated is read instead, so a role lookup by name has to
 * use the separated form, for example `PRN001` is found as `P R N 0 0 1`.
 * @param {string} number
 * @returns {string}
 */
export function spokenNumber(number) {
  return separateCharacters(number)
}
