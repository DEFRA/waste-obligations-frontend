import { expect, test } from '../fixtures/test.js'

import { csoObligationsPath } from '../fixtures/csoc-scenario.js'
import { producerObligationsPath } from '../fixtures/producer-scenario.js'
import { INTEGRATION_OBLIGATION_YEAR } from '../fixtures/shared.js'
import { visitAuthenticatedPath } from '../helpers/auth.js'

// Until the PRN and PERN search is rebuilt here, these links open the
// Packaging (Azure) search, with the year, Welsh when chosen, and this page to
// come back to.
const PACKAGING_SEARCH =
  'https://localhost:7084/report-data/view-awaiting-acceptance'

const year = INTEGRATION_OBLIGATION_YEAR

const pages = [
  {
    name: 'producer Manage Obligations page',
    path: `${producerObligationsPath()}?year=${year}`,
    link: 'View all PRNs and PERNs',
    welshLink: 'Gweld yr holl PERNs a PRNs',
    year: String(year)
  },
  {
    name: 'scheme Manage Obligations page',
    path: `${csoObligationsPath()}?year=${year}`,
    link: 'View all PRNs and PERNs',
    welshLink: 'Gweld yr holl PERNs a PRNs',
    year: String(year)
  },
  {
    name: 'producer 2025 certificate record',
    path: `${producerObligationsPath()}/compliance-record`,
    link: 'View PRNs and PERNs issued in 2025',
    welshLink: 'Gweld PRNs a PERNs a roddwyd yn 2025',
    year: null
  },
  {
    name: 'scheme 2025 statement record',
    path: `${csoObligationsPath()}/compliance-record`,
    link: 'View PRNs and PERNs issued in 2025',
    welshLink: 'Gweld PRNs a PERNs a roddwyd yn 2025',
    year: null
  }
]

async function searchLinkUrl(page, name) {
  const link = page.getByRole('link', { name, exact: true })
  await expect(link).toBeVisible()
  return new URL(await link.getAttribute('href'))
}

test.describe('Links to the Packaging PRN and PERN search', () => {
  for (const scenario of pages) {
    test(`the ${scenario.name} links to the search for its year, with the way back to the page`, async ({
      page
    }) => {
      await visitAuthenticatedPath(page, scenario.path)

      const url = await searchLinkUrl(page, scenario.link)

      expect(`${url.origin}${url.pathname}`).toBe(PACKAGING_SEARCH)
      expect(url.searchParams.get('year')).toBe(scenario.year)
      expect(url.searchParams.has('lang')).toBe(false)
      // The page's public address, through the reverse proxy when there is one
      expect(url.searchParams.get('returnUrl')).toBe(page.url())
    })

    test(`the ${scenario.name} in Welsh asks the search for Welsh`, async ({
      page
    }) => {
      const welshPath = `${scenario.path}${scenario.path.includes('?') ? '&' : '?'}lang=cy`
      await visitAuthenticatedPath(page, welshPath)

      const url = await searchLinkUrl(page, scenario.welshLink)

      expect(`${url.origin}${url.pathname}`).toBe(PACKAGING_SEARCH)
      expect(url.searchParams.get('lang')).toBe('cy')
      expect(url.searchParams.get('returnUrl')).toBe(page.url())
    })
  }
})
