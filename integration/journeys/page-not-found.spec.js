import { expect, test } from '../fixtures/test.js'

import { producerObligationsPath } from '../fixtures/producer-scenario.js'
import { visitAuthenticatedPath } from '../helpers/auth.js'

test.describe('Page not found', () => {
  test('keeps a signed-in user signed in, in this service and in their language', async ({
    page,
    baseURL
  }) => {
    const header = page.getByRole('banner')
    const serviceRoot = baseURL.replace(/\/$/, '')

    await visitAuthenticatedPath(
      page,
      `${producerObligationsPath()}/choose-year`
    )
    // The two slashes make "/example.com" look like another website's address.
    await page.goto(`${serviceRoot}//example.com`)

    await expect(
      page.getByRole('heading', { name: 'Page not found', level: 1 })
    ).toBeVisible()
    await expect(header.getByRole('link', { name: 'Home' })).toBeVisible()
    await expect(
      header.getByRole('link', { name: 'Manage account' })
    ).toBeVisible()
    await expect(header.getByRole('link', { name: 'Sign out' })).toBeVisible()

    await page.getByRole('link', { name: 'Cymraeg' }).click()

    await expect(page).toHaveURL(`${serviceRoot}/example.com?lang=cy`)
    await expect(
      page.getByRole('heading', {
        name: 'Heb ddod o hyd i’r dudalen',
        level: 1
      })
    ).toBeVisible()
    await expect(header.getByRole('link', { name: 'Allgofnodi' })).toBeVisible()

    await page.goto(`${serviceRoot}/another-missing-page`)

    await expect(
      page.getByRole('heading', {
        name: 'Heb ddod o hyd i’r dudalen',
        level: 1
      })
    ).toBeVisible()
  })
})
