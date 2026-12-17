import { formatDate } from '#/config/nunjucks/filters/format-date.js'
import { translate } from '#/server/common/helpers/i18n/translate.js'
import { noteMaterialName } from '#/server/routes/_shared/prns/prn-material-names.js'
import { PRN_STATUS } from '#/server/services/schemas/waste-obligations.schemas.js'

const CSV_DATE_FORMAT = 'dd/MM/yyyy'
const FORMULA_PREFIX = /^[=+\-@\t\r]/
const NEEDS_QUOTING = /[",\r\n]/

const STATUS_KEYS = Object.freeze({
  [PRN_STATUS.AWAITING_ACCEPTANCE]: 'awaitingAcceptance',
  [PRN_STATUS.ACCEPTED]: 'accepted',
  [PRN_STATUS.REJECTED]: 'rejected',
  [PRN_STATUS.CANCELLED]: 'cancelled'
})

export const ALL_COLUMNS = Object.freeze([
  'prnOrPernNumber',
  'prnOrPern',
  'status',
  'issuedBy',
  'issuedTo',
  'accreditationNumber',
  'dateIssued',
  'decemberWaste',
  'obligationYear',
  'material',
  'recyclingProcess',
  'tonnes',
  'dateAccepted',
  'dateCancelled',
  'issuerNote'
])

const COMPLIANCE_ONLY_COLUMNS = new Set(['dateIssued', 'obligationYear'])

/** The columns of the Manage Obligations download: all but the two the compliance record download adds. */
export const OBLIGATIONS_COLUMNS = Object.freeze(
  ALL_COLUMNS.filter((column) => !COMPLIANCE_ONLY_COLUMNS.has(column))
)

/**
 * One CSV cell. Text starting with a spreadsheet formula character is prefixed
 * with an apostrophe so a spreadsheet shows it as text rather than running it.
 * Numbers are written as they are.
 *
 * @param {string|number|null|undefined} value
 * @returns {string}
 */
export function csvCell(value) {
  if (value === null || value === undefined) {
    return ''
  }

  if (typeof value === 'number') {
    return String(value)
  }

  const text = FORMULA_PREFIX.test(value) ? `'${value}` : value

  return NEEDS_QUOTING.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

// The note's own material, named as the PRNs list names it (by its issue date
// for paper). A material with no name is written as it was sent.
function materialName(locale, prn) {
  if (!prn.material) {
    return ''
  }

  return noteMaterialName(locale, prn) ?? prn.material
}

function csvDate(value) {
  return value ? formatDate(value, CSV_DATE_FORMAT) : ''
}

// The API does not send acceptedAt for every PRN yet. An accepted PRN's last
// update is the nearest date it holds, so use that when acceptedAt is missing.
function acceptedDate(prn) {
  return prn.audit?.acceptedAt ?? prn.audit?.updatedAt
}

function cancelledDate(prn) {
  return prn.audit?.cancelledAt ?? prn.audit?.updatedAt
}

function cellGetters(prn, locale) {
  const t = (key) => translate(locale, `prns.csv.${key}`)
  const status = prn.status
  const statusKey = STATUS_KEYS[status]

  return {
    prnOrPernNumber: () => prn.number,
    prnOrPern: () => prn.type,
    status: () => (statusKey ? t(`status.${statusKey}`) : (status ?? '')),
    issuedBy: () => prn.issuer?.organisationName,
    issuedTo: () => prn.recipient?.displayName ?? prn.recipient?.name,
    accreditationNumber: () => prn.accreditationNumber,
    dateIssued: () => csvDate(prn.issuedAt),
    decemberWaste: () => t(prn.decemberWaste ? 'yes' : 'no'),
    obligationYear: () => prn.obligationYear,
    material: () => materialName(locale, prn),
    recyclingProcess: () => prn.recyclingProcess,
    tonnes: () => prn.tonnage ?? 0,
    dateAccepted: () =>
      status === PRN_STATUS.ACCEPTED
        ? csvDate(acceptedDate(prn))
        : t('notAccepted'),
    dateCancelled: () =>
      status === PRN_STATUS.CANCELLED
        ? csvDate(cancelledDate(prn))
        : t('notCancelled'),
    issuerNote: () =>
      prn.additionalNotes?.trim() ? prn.additionalNotes : t('notProvided')
  }
}

// These are the stable field names exposed by Waste Obligations. Issue date
// also selects the paper label, even when the date column is hidden.
const exportFields = {
  prnOrPernNumber: 'number',
  prnOrPern: 'type',
  dateIssued: 'issuedAt',
  issuedBy: 'issuer.organisationName',
  issuedTo: 'recipient.displayName',
  dateAccepted: 'audit.acceptedAt',
  dateCancelled: 'audit.cancelledAt',
  issuerNote: 'additionalNotes',
  tonnes: 'tonnage'
}

export function prnExportFields(columns = ALL_COLUMNS) {
  const fields = columns.map((column) => exportFields[column] ?? column)
  if (columns.includes('material')) {
    fields.push('issuedAt')
  }
  if (columns.includes('dateAccepted') || columns.includes('dateCancelled')) {
    fields.push('status', 'audit.updatedAt')
  }
  return [...new Set([...fields, 'obligationYear'])]
}

export function csvHeader(locale, columns = ALL_COLUMNS) {
  return (
    columns
      .map((column) => csvCell(translate(locale, `prns.csv.columns.${column}`)))
      .join(',') + '\r\n'
  )
}

export function csvRow(prn, locale, columns = ALL_COLUMNS) {
  const getters = cellGetters(prn, locale)
  return columns.map((column) => csvCell(getters[column]())).join(',') + '\r\n'
}
