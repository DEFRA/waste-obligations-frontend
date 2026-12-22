import { expect, test } from '../fixtures/test.js'

import {
  INTEGRATION_OBLIGATION_YEAR,
  PRODUCER_NOT_MET_ORGANISATION_ID,
  producerCertificatePath
} from '../fixtures/producer-scenario.js'
import { visitAuthenticatedPath } from '../helpers/auth.js'
import { addressOf } from '../helpers/address.js'

test.describe('Producer certificate submit not met obligations', () => {
  test('shows material not-met status without overall banner on submit', async ({
    page
  }) => {
    const year = INTEGRATION_OBLIGATION_YEAR
    const organisationId = PRODUCER_NOT_MET_ORGANISATION_ID
    const certificateAboutUrl = `${producerCertificatePath(organisationId)}?year=${year}`
    const submitUrl = `${producerCertificatePath(organisationId, '/submit')}?year=${year}`

    await visitAuthenticatedPath(page, certificateAboutUrl)
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page).toHaveURL(
      new RegExp(`${addressOf(submitUrl).replace('?', '\\?')}$`)
    )

    await expect(page.getByText('Not met').first()).toBeVisible()
    await expect(
      page.getByText('Recycling obligations have not been met')
    ).toHaveCount(0)
  })
})
