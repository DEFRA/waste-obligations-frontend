import {
  getComplianceYear,
  isFutureYearWindow,
  isSubmissionDeadlinePassed
} from '#/server/common/helpers/compliance-year.js'

/** The earliest year a user can choose. */
export const EARLIEST_SELECTABLE_YEAR = 2025

/**
 * The last year whose obligations were calculated before the certificate of
 * compliance replaced them: it has no obligations to manage, so choosing it
 * (or any earlier year) leads to the compliance record page instead.
 */
export const COMPLIANCE_RECORD_YEAR = 2025

/**
 * The years a user can choose to manage, newest first: next year only in
 * December and January (UK time), then the current compliance year, then each
 * earlier year back to the earliest.
 *
 * @param {Date} date
 * @returns {number[]}
 */
export function getSelectableYears(date) {
  const currentYear = getComplianceYear(date)
  const years = []

  if (isFutureYearWindow(date)) {
    years.push(currentYear + 1)
  }

  for (let year = currentYear; year >= EARLIEST_SELECTABLE_YEAR; year--) {
    years.push(year)
  }

  return years
}

/**
 * Whether a year is a previous year to view rather than manage: its 31 January
 * deadline has passed, and it is after the compliance record year, which has
 * its own page.
 *
 * @param {number} year
 * @param {Date} date
 * @returns {boolean}
 */
export function isPreviousYear(year, date) {
  return (
    year > COMPLIANCE_RECORD_YEAR && isSubmissionDeadlinePassed(year + 1, date)
  )
}
