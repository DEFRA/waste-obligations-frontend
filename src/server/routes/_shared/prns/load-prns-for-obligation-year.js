const FETCH_PAGE_SIZE = 100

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
  let page = 1
  let total = 0

  do {
    // Pages depend on each other (the total comes from the first), so they
    // are fetched in turn.
    const response = await wasteObligationsApi.getOrganisationPrns(id, {
      obligationYear,
      page,
      pageSize: FETCH_PAGE_SIZE
    })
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
  } while ((page - 1) * FETCH_PAGE_SIZE < total)

  return prns.filter((prn) => prn.obligationYear === obligationYear)
}
