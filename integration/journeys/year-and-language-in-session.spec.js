import { expect, test } from '../fixtures/test.js'

import { csoStatementPath } from '../fixtures/csoc-scenario.js'
import {
  INTEGRATION_OBLIGATION_YEAR,
  PRODUCER_AWAITING_ACCEPTANCE_PRN_ID,
  PRODUCER_ORGANISATION_ID,
  producerCertificatePath,
  producerConfirmAcceptPrnPath,
  producerConfirmRejectPrnPath,
  producerObligationsPath,
  producerPrnsPath
} from '../fixtures/producer-scenario.js'
import { visitAuthenticatedPath } from '../helpers/auth.js'

const WIREMOCK_URL =
  process.env.INTEGRATION_WIREMOCK_URL ?? 'http://localhost:9080'
const year = INTEGRATION_OBLIGATION_YEAR
const OTHER_YEAR = year - 1

function currentAddress(page) {
  const { pathname, search } = new URL(page.url())

  return { pathname, search }
}

async function declarationRequestYearsSince(startedAt) {
  const response = await fetch(`${WIREMOCK_URL}/__admin/requests`)
  const entries = await response.json()

  return entries
    .filter(
      ({ Request }) =>
        Request.Method === 'POST' &&
        Request.Path ===
          `/organisations/${PRODUCER_ORGANISATION_ID}/compliance-declarations` &&
        new Date(Request.DateTime) >= startedAt
    )
    .map(({ Request }) => JSON.parse(Request.Body).obligationYear)
}

test.describe('Year and language kept between pages', () => {
  test('arriving from Packaging with a year and Welsh keeps both out of the address', async ({
    page
  }) => {
    await visitAuthenticatedPath(
      page,
      `${producerObligationsPath()}?year=${year}&lang=cy`
    )

    expect(currentAddress(page).search).toBe('')
    await expect(page.locator('html')).toHaveAttribute('lang', 'cy')
    await expect(page.locator('h1')).toContainText(String(year))
  })

  test('the next page opened without a year or language still shows them', async ({
    page
  }) => {
    await visitAuthenticatedPath(
      page,
      `${producerObligationsPath()}?year=${year}&lang=cy`
    )

    await visitAuthenticatedPath(page, producerObligationsPath())

    expect(currentAddress(page).search).toBe('')
    await expect(page.locator('html')).toHaveAttribute('lang', 'cy')
    await expect(page.locator('h1')).toContainText(String(year))
  })

  test('an unknown language is removed and the page is shown in English', async ({
    page
  }) => {
    await visitAuthenticatedPath(
      page,
      `${producerObligationsPath()}?year=${year}&lang=cy`
    )

    await visitAuthenticatedPath(page, `${producerObligationsPath()}?lang=fr`)

    expect(currentAddress(page).search).toBe('')
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    await expect(page.locator('h1')).toContainText(String(year))
  })

  test('a year the user cannot choose is not kept', async ({ page }) => {
    await visitAuthenticatedPath(
      page,
      `${producerObligationsPath()}?year=${year}`
    )

    await visitAuthenticatedPath(
      page,
      `${producerObligationsPath()}?year=1999`,
      { expectExactPath: false, keepsAddress: true }
    )
    await visitAuthenticatedPath(page, producerObligationsPath())

    await expect(page.locator('h1')).toContainText(String(year))
  })

  test('choosing another year in one tab gives the next page the new year', async ({
    page
  }) => {
    await visitAuthenticatedPath(
      page,
      `${producerObligationsPath()}?year=${year}`
    )

    const otherTab = await page.context().newPage()
    await visitAuthenticatedPath(
      otherTab,
      `${producerObligationsPath()}?year=${OTHER_YEAR}`,
      { expectExactPath: false }
    )
    await visitAuthenticatedPath(page, producerObligationsPath(), {
      expectExactPath: false
    })

    expect(new URL(page.url()).pathname).toContain('/obligations/')
    await expect(page.locator('h1')).toContainText(String(OTHER_YEAR))
  })

  test('submitting from a page acts on the year that page showed after another tab chose a different year', async ({
    page
  }) => {
    const startedAt = new Date()

    await visitAuthenticatedPath(
      page,
      `${producerCertificatePath('/submit')}?year=${year}`
    )

    const otherTab = await page.context().newPage()
    await visitAuthenticatedPath(
      otherTab,
      `${producerObligationsPath()}?year=${OTHER_YEAR}`,
      { expectExactPath: false }
    )

    await page.getByLabel('Your full name').fill('Jane Doe')
    await page.getByRole('button', { name: 'Confirm and submit' }).click()

    await expect(page).toHaveTitle(/Certificate of compliance submitted/)
    expect(await declarationRequestYearsSince(startedAt)).toEqual([year])
  })
  test.describe('every form that acts on a year carries the year of its page', () => {
    const formYear = (page) =>
      page.locator('form input[type="hidden"][name="year"]')

    test('the accept and reject confirmations', async ({ page }) => {
      await visitAuthenticatedPath(
        page,
        `${producerConfirmAcceptPrnPath(PRODUCER_AWAITING_ACCEPTANCE_PRN_ID)}?year=${year}`
      )
      await expect(formYear(page)).toHaveValue(String(year))

      await visitAuthenticatedPath(
        page,
        `${producerConfirmRejectPrnPath(PRODUCER_AWAITING_ACCEPTANCE_PRN_ID)}?year=${year}`
      )
      await expect(formYear(page)).toHaveValue(String(year))
    })

    test('the check selection page', async ({ page }) => {
      await visitAuthenticatedPath(page, `${producerPrnsPath()}?year=${year}`)
      await page.getByRole('checkbox').first().check()
      await page
        .getByRole('button', { name: 'Accept selected PRNs and PERNs' })
        .click()

      await expect(page).toHaveTitle(/Check your selection before accepting/)
      await expect(formYear(page)).toHaveValue(String(year))
    })

    test('the certificate and statement of compliance', async ({ page }) => {
      await visitAuthenticatedPath(
        page,
        `${producerCertificatePath('/submit')}?year=${year}`
      )
      await expect(formYear(page)).toHaveValue(String(year))

      await visitAuthenticatedPath(
        page,
        `${csoStatementPath('/submit')}?year=${year}`
      )
      await expect(formYear(page)).toHaveValue(String(year))
    })
  })
})
