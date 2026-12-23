import { separateCharacters } from '../../src/config/nunjucks/filters/spoken-digits.js'

/**
 * The spoken copy of a PRN or PERN number, with every letter and digit separated, for example `P R N 0 0 1`.
 * Links and checkboxes carry it as their accessible description; a remove button has it in its name.
 * @param {string} number
 * @returns {string}
 */
export function spokenNumber(number) {
  return separateCharacters(number)
}
