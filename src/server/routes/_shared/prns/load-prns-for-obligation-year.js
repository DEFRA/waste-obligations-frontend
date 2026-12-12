import { statusCodes } from '#/server/common/constants/status-codes.js'
import { ApiError } from '#/server/services/base/api-error.js'

const EXPORT_PAGE_SIZE = 500
const LEGACY_PAGE_SIZE = 100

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
  const seenIds = new Set()
  const prns = []
  let pageSize = EXPORT_PAGE_SIZE
  let page = 1
  let total = 0

  while (page === 1 || (page - 1) * pageSize < total) {
    let response
    try {
      response = await wasteObligationsApi.getOrganisationPrns(id, {
        obligationYear,
        page,
        pageSize
      })
    } catch (error) {
      // Older API instances reject the larger page size. Only retry the
      // first page so a switch of page size can never skip records.
      if (
        page === 1 &&
        pageSize === EXPORT_PAGE_SIZE &&
        error instanceof ApiError &&
        error.status === statusCodes.badRequest &&
        error.errors?.PageSize
      ) {
        pageSize = LEGACY_PAGE_SIZE
        continue
      }
      throw error
    }
    const items = response.prns ?? []

    total = response.total ?? items.length

    for (const prn of items) {
      if (!seenIds.has(prn.id)) {
        seenIds.add(prn.id)
        prns.push(prn)
      }
    }

    if (items.length === 0) {
      break
    }

    page += 1
  }

  return prns.filter((prn) => prn.obligationYear === obligationYear)
}
