import { statusCodes } from '#/server/common/constants/status-codes.js'
import { ApiError } from '#/server/services/base/api-error.js'

const EXPORT_PAGE_SIZE = 500
const LEGACY_PAGE_SIZE = 100
const MAX_PARALLEL_PAGES = 3

/**
 * Every PRN and PERN issued to `id` for an obligation year, in any status.
 *
 * Ask for the assigned year on every page. Keep the year check below for
 * older servers that ignore the filter during a rolling deployment.
 *
 * @param {object} wasteObligationsApi
 * @param {string} id organisation or scheme id
 * @param {number} obligationYear
 * @returns {Promise<object[]>}
 */
export async function loadPrnsForObligationYear(
  wasteObligationsApi,
  id,
  obligationYear
) {
  let pageSize = EXPORT_PAGE_SIZE
  const readPage = (page) =>
    wasteObligationsApi.getOrganisationPrns(id, {
      obligationYear,
      page,
      pageSize
    })

  let first
  try {
    first = await readPage(1)
  } catch (error) {
    // Only switch sizes before paging, otherwise records could be skipped.
    if (
      !(error instanceof ApiError) ||
      error.status !== statusCodes.badRequest ||
      !error.errors?.PageSize
    ) {
      throw error
    }
    pageSize = LEGACY_PAGE_SIZE
    first = await readPage(1)
  }

  const notes = new Map()
  const pageCount = Math.ceil((first.total ?? 0) / pageSize)
  let batch = [first]
  let nextPage = 2
  while (batch.length) {
    // Promise.all preserves page order even when later pages arrive first.
    for (const { prns } of batch) {
      if (!prns?.length) {
        return [...notes.values()]
      }
      for (const prn of prns) {
        if (prn.obligationYear === obligationYear && !notes.has(prn.id)) {
          notes.set(prn.id, prn)
        }
      }
    }
    const requests = []
    while (nextPage <= pageCount && requests.length < MAX_PARALLEL_PAGES) {
      requests.push(readPage(nextPage++))
    }
    batch = await Promise.all(requests)
  }
  return [...notes.values()]
}
