import { expect, test } from '../fixtures/test.js'

import {
  INTEGRATION_OBLIGATION_YEAR,
  producerObligationsPath
} from '../fixtures/producer-scenario.js'
import { visitAuthenticatedPath } from '../helpers/auth.js'

test.describe('Producer choose a year', () => {
  test('asks for a year, shows an error when none is chosen, then shows that year', async ({
    page
  }) => {
    const year = INTEGRATION_OBLIGATION_YEAR

    await visitAuthenticatedPath(
      page,
      `${producerObligationsPath()}/choose-year`
    )

    await expect(page).toHaveTitle(/Choose a year/)
    await expect(
      page.getByRole('heading', { name: 'Choose a year', level: 1 })
    ).toBeVisible()
    await expect(page.getByRole('radio')).toHaveCount(3)
    await expect(
      page.getByRole('radio', { name: String(year + 1) })
    ).toBeVisible()
    await expect(
      page.getByRole('radio', { name: String(year) })
    ).not.toBeChecked()
    await expect(page.getByRole('radio', { name: '2025' })).toBeVisible()

    await page.getByRole('button', { name: 'Continue' }).click()

    await expect(
      page.getByRole('heading', { name: 'There is a problem' })
    ).toBeVisible()
    await expect(
      page.getByRole('link', { name: 'Select a year' })
    ).toBeVisible()
    await expect(page).toHaveTitle(/Error: Choose a year/)

    await page.getByRole('radio', { name: String(year) }).check()
    await page.getByRole('button', { name: 'Continue' }).click()

    await expect(
      page.getByRole('heading', {
        name: `Manage your ${year} recycling obligations`,
        level: 1
      })
    ).toBeVisible()
  })

  test('Back on each year page follows the year rules, whichever page came before', async ({
    page
  }) => {
    const year = INTEGRATION_OBLIGATION_YEAR
    const chooseYearPath = `${producerObligationsPath()}/choose-year`
    const chooseYearUrl = new RegExp(`${chooseYearPath}$`)
    const backLink = page.getByRole('link', { name: 'Back', exact: true })
    // Account home is the packaging service's own page, outside this service:
    // it may sit under a path prefix and carry a language query.
    const accountHome = /^https?:\/\/[^/]+(\/[^?#]*)?\/report-data(\?[^#]*)?$/

    await visitAuthenticatedPath(page, chooseYearPath)
    await expect(backLink).toHaveAttribute('href', accountHome)

    await page.getByRole('radio', { name: '2025' }).check()
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(
      page.getByRole('heading', {
        name: 'Your 2025 recycling obligations',
        level: 1
      })
    ).toBeVisible()

    await backLink.click()
    await expect(page).toHaveURL(chooseYearUrl)
    await expect(backLink).toHaveAttribute('href', accountHome)

    await page.getByRole('radio', { name: String(year) }).check()
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(
      page.getByRole('heading', {
        name: `Manage your ${year} recycling obligations`,
        level: 1
      })
    ).toBeVisible()

    await backLink.click()
    await expect(page).toHaveURL(chooseYearUrl)
    await expect(backLink).toHaveAttribute('href', accountHome)
  })

  test('choosing 2025 shows the certificate of compliance record for 2025', async ({
    page
  }) => {
    await visitAuthenticatedPath(
      page,
      `${producerObligationsPath()}/choose-year`
    )

    await page.getByRole('radio', { name: '2025' }).check()
    await page.getByRole('button', { name: 'Continue' }).click()

    await expect(
      page.getByRole('heading', {
        name: 'Your 2025 recycling obligations',
        level: 1
      })
    ).toBeVisible()
    await expect(
      page.getByText('You cannot view your 2025 certificate of compliance')
    ).toBeVisible()
    await expect(
      page.getByRole('link', {
        name: 'packagingproducers@environment-agency.gov.uk'
      })
    ).toBeVisible()
  })

  test('keeps the chosen year on reload and browser Back after arriving from account home', async ({
    page
  }) => {
    const year = INTEGRATION_OBLIGATION_YEAR
    const chooseYearPath = `${producerObligationsPath()}/choose-year`
    const chosen = page.getByRole('radio', { name: String(year) })
    // The default account home: a browser sends only its origin to another site.
    const referer = 'https://localhost:7084/'

    await visitAuthenticatedPath(page, chooseYearPath)
    await page.goto(chooseYearPath.slice(1), { referer })
    await chosen.check()
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(
      page.getByRole('heading', {
        name: `Manage your ${year} recycling obligations`,
        level: 1
      })
    ).toBeVisible()

    await page.goBack()
    await page.reload()
    await expect(chosen).toBeChecked()

    await page.goto(chooseYearPath.slice(1), { referer })
    await expect(chosen).not.toBeChecked()
  })
})
