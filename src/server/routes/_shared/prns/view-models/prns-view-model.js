import {
  hasLocaleKey,
  translate
} from '#/server/common/helpers/i18n/translate.js'
import { now as applicationNow } from '#/server/common/helpers/clock.js'
import { withForwardedPrefix } from '#/server/common/helpers/proxy/forwarded-prefix.js'
import {
  buildDecemberWasteFlash,
  canMultiSelectPrn
} from '#/server/routes/_shared/prns/available-acceptance-years.js'
import { buildPrnsPagination } from '#/server/routes/_shared/prns/prns-pagination.js'
import { buildPrnsSortFilter } from '#/server/routes/_shared/prns/prns-sort-filter.js'
import {
  formatPrnIssuedAt,
  formatTonnage,
  prnDetailPath,
  prnIssuerName,
  prnTonnage
} from './prn-row-fields.js'

// `prns.list.material.<key>` for each API material.
const ROW_MATERIAL_KEYS = Object.freeze({
  Aluminium: 'aluminium',
  Glass: 'glassOther',
  GlassRemelt: 'glassRemelt',
  Paper: 'paper',
  Fibre: 'fibre',
  Plastic: 'plastic',
  Steel: 'steel',
  Wood: 'wood'
})

// A row's material from `prns.list.material`. A material with no key there is
// shown as the API names it; a missing one is left blank.
function rowMaterialText(locale, material) {
  if (!material) {
    return ''
  }

  const key = `prns.list.material.${ROW_MATERIAL_KEYS[material]}`

  return ROW_MATERIAL_KEYS[material] && hasLocaleKey(locale, key)
    ? translate(locale, key)
    : material
}

/**
 * Ordered column keys for the awaiting-acceptance PRNs table.
 * Each key doubles as the `prns.list.table.<key>` locale heading and the
 * property name of the matching cell on each row object.
 */
const COLUMN_KEYS = [
  'number',
  'material',
  'issuedAt',
  'decemberWaste',
  'issuer',
  'tonnage',
  'issuerNote'
]

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function decemberWasteText(locale, prn) {
  return prn.decemberWaste
    ? translate(locale, 'prns.list.yes')
    : translate(locale, 'prns.list.no')
}

function issuerNoteText(locale, prn) {
  const note = prn.additionalNotes?.trim()

  return note || translate(locale, 'prns.list.notProvided')
}

function resultsRange({ page, pageSize, count }) {
  if (count === 0) {
    return { from: 0, to: 0 }
  }

  const currentPage = Number.isInteger(page) && page > 0 ? page : 1
  const currentPageSize =
    Number.isInteger(pageSize) && pageSize > 0 ? pageSize : count
  const from = (currentPage - 1) * currentPageSize + 1

  return {
    from,
    to: from + count - 1
  }
}

function buildNumberCellHtml({
  prn,
  viewHref,
  canMultiSelect,
  selected,
  locale
}) {
  const number = escapeHtml(prn.number)
  const link = `<a class="govuk-link" href="${viewHref}">${number}</a>`

  if (!canMultiSelect) {
    return link
  }

  const checkboxId = `prn-select-${escapeHtml(prn.id)}`
  const hint = escapeHtml(
    translate(locale, 'prns.list.selectPrnHiddenText', { number: prn.number })
  )

  return `<div class="govuk-checkboxes govuk-checkboxes--small" data-module="govuk-checkboxes">
  <div class="govuk-checkboxes__item">
    <input class="govuk-checkboxes__input" id="${checkboxId}" name="selectedPrnIds" type="checkbox" value="${escapeHtml(prn.id)}"${selected ? ' checked' : ''}>
    <label class="govuk-label govuk-checkboxes__label" for="${checkboxId}">
      <span class="govuk-visually-hidden">${hint}</span>
      ${link}
    </label>
  </div>
</div>`
}

function buildRow({
  prn,
  pathId,
  userType,
  locale,
  request,
  now,
  selectedPrnIds,
  canAcceptOrReject
}) {
  const year = request?.query?.year ?? prn.obligationYear
  const viewHref = withForwardedPrefix(
    request,
    prnDetailPath(userType, pathId, prn.id, year)
  )
  const canMultiSelect = canAcceptOrReject && canMultiSelectPrn(prn, { now })

  return {
    canMultiSelect,
    decemberWasteFlash: buildDecemberWasteFlash(prn, locale, { now }),
    number: {
      html: buildNumberCellHtml({
        prn,
        viewHref,
        canMultiSelect,
        selected: canMultiSelect && selectedPrnIds.includes(prn.id),
        locale
      })
    },
    material: {
      text: rowMaterialText(locale, prn.material)
    },
    issuedAt: { text: formatPrnIssuedAt(prn) },
    decemberWaste: { text: decemberWasteText(locale, prn) },
    issuer: { text: prnIssuerName(prn) },
    tonnage: { text: formatTonnage(prnTonnage(prn)), format: 'numeric' },
    issuerNote: { text: issuerNoteText(locale, prn) }
  }
}

/**
 * Build the view model for the organisation PRNs/PERNs awaiting-acceptance list.
 *
 * @param {object} options
 * @param {Array} [options.prns]
 * @param {string} options.pathId
 * @param {'producer'|'cso'} options.userType
 * @param {string} [options.locale]
 * @param {object} [options.request]
 * @param {Date} [options.now]
 * @param {number} [options.page]
 * @param {number} [options.pageSize]
 * @param {number} [options.total]
 * @param {Array<string>} [options.selectedPrnIds] the PRNs to show ticked
 * @param {boolean} [options.canAcceptOrReject] false for a user who can only view notes: nothing can be ticked
 */
export function buildPrnsViewModel({
  prns = [],
  pathId,
  userType,
  locale = 'en',
  request,
  now = applicationNow(),
  page,
  pageSize,
  total,
  selectedPrnIds = [],
  canAcceptOrReject = true
} = {}) {
  const columns = COLUMN_KEYS.map((key) => ({
    key,
    heading: translate(locale, `prns.list.table.${key}`)
  }))
  const rows = prns.map((prn) =>
    buildRow({
      prn,
      pathId,
      userType,
      locale,
      request,
      now,
      selectedPrnIds,
      canAcceptOrReject
    })
  )
  const count = rows.length
  const { from: resultsFrom, to: resultsTo } = resultsRange({
    page,
    pageSize,
    count
  })
  const { year, sort, material } = request?.query ?? {}

  return {
    classes: 'app-prns-table',
    columns,
    rows,
    count,
    resultsFrom,
    resultsTo,
    // Zero rows only means "none awaiting acceptance" when nothing is filtering them out -
    // a material filter narrowing an otherwise non-empty list to zero should show the empty
    // table, not that message.
    hasMaterialFilter: Boolean(material),
    sortFilter: buildPrnsSortFilter({
      userType,
      pathId,
      locale,
      request,
      year,
      sort,
      material,
      pageSize: request?.query?.pageSize
    }),
    pagination: buildPrnsPagination({
      page,
      pageSize,
      total,
      userType,
      pathId,
      locale,
      request
    }),
    showAcceptSelectedButton: rows.some((row) => row.canMultiSelect)
  }
}
