import { now } from '#/server/common/helpers/clock.js'
import { withYearQuery } from '#/server/common/helpers/paths.js'
import { isPreviousYear } from './selectable-years.js'

function obligationsHomePath(basePath, id, year) {
  return withYearQuery(`${basePath}/${id}/obligations`, year)
}

export function csoObligationsHomePath(schemeId, year) {
  return obligationsHomePath('/cso', schemeId, year)
}
export function producerObligationsHomePath(organisationId, year) {
  return obligationsHomePath('/producer', organisationId, year)
}

export function csoObligationsChooseYearPath(schemeId) {
  return `/cso/${schemeId}/obligations/choose-year`
}
export function producerObligationsChooseYearPath(organisationId) {
  return `/producer/${organisationId}/obligations/choose-year`
}

function obligationMaterialPath(basePath, id, materialSlug, year) {
  return withYearQuery(`${basePath}/${id}/obligations/${materialSlug}`, year)
}

export function csoObligationMaterialPath(schemeId, materialSlug, year) {
  return obligationMaterialPath('/cso', schemeId, materialSlug, year)
}
export function producerObligationMaterialPath(
  organisationId,
  materialSlug,
  year
) {
  return obligationMaterialPath('/producer', organisationId, materialSlug, year)
}

export function producerPreviousYearPath(organisationId, year) {
  return withYearQuery(
    `/producer/${organisationId}/obligations/previous-year`,
    year
  )
}

export function csoPreviousYearPath(schemeId, year) {
  return withYearQuery(`/cso/${schemeId}/obligations/previous-year`, year)
}

export function producerComplianceRecordPath(organisationId) {
  return `/producer/${organisationId}/obligations/compliance-record`
}

export function csoComplianceRecordPath(schemeId) {
  return `/cso/${schemeId}/obligations/compliance-record`
}

export function producerPrnsCsvPath(organisationId) {
  return `/producer/${organisationId}/obligations/compliance-record/prns.csv`
}

export function csoPrnsCsvPath(schemeId) {
  return `/cso/${schemeId}/obligations/compliance-record/prns.csv`
}

export function producerObligationsPrnsCsvPath(organisationId, year) {
  return withYearQuery(`/producer/${organisationId}/obligations/prns.csv`, year)
}

export function csoObligationsPrnsCsvPath(schemeId, year) {
  return withYearQuery(`/cso/${schemeId}/obligations/prns.csv`, year)
}

/**
 * Where a page for a year goes back to: the previous year page once the year's
 * deadline has passed, the Manage Obligations page otherwise.
 *
 * @param {(id: string, year: number) => string} homePath
 * @param {(id: string, year: number) => string} previousYearPath
 * @returns {(id: string, year: number) => string}
 */
export function backToYearPage(homePath, previousYearPath) {
  return (id, year) =>
    isPreviousYear(year, now())
      ? previousYearPath(id, year)
      : homePath(id, year)
}
