import { expect, test } from '../fixtures/test.js'

import { producerObligationsPath } from '../fixtures/producer-scenario.js'
import { visitAuthenticatedPath } from '../helpers/auth.js'

test.describe('Language switch', () => {
  test('names each language in its own language and switches between them', async ({
    page
  }) => {
    const languages = page.getByRole('navigation', { name: /Language|Iaith/ })
    const footerLink = (name) =>
      page.getByRole('contentinfo').getByRole('link', { name })
    const govUk =
      'https://www.gov.uk/guidance/extended-producer-responsibility-for-packaging'

    await visitAuthenticatedPath(
      page,
      `${producerObligationsPath()}/choose-year`
    )

    await expect(languages.getByText('English')).toBeVisible()
    await expect(languages.getByRole('link', { name: 'English' })).toHaveCount(
      0
    )

    await expect(footerLink('Privacy')).toHaveAttribute(
      'href',
      `${govUk}-privacy-policy`
    )
    await expect(footerLink('Accessibility')).toHaveAttribute(
      'href',
      `${govUk}-accessibility-statement`
    )

    await languages.getByRole('link', { name: 'Cymraeg' }).click()

    await expect(
      page.getByRole('heading', { name: 'Dewiswch flwyddyn', level: 1 })
    ).toBeVisible()
    await expect(languages.getByText('Cymraeg')).toBeVisible()
    await expect(languages.getByRole('link', { name: 'Cymraeg' })).toHaveCount(
      0
    )
    await expect(languages).not.toContainText('Saesneg')
    await expect(footerLink('Preifatrwydd')).toHaveAttribute(
      'href',
      `${govUk}-privacy-policy.cy`
    )
    await expect(footerLink('Datganiad hygyrchedd')).toHaveAttribute(
      'href',
      `${govUk}-accessibility-statement.cy`
    )

    await languages.getByRole('link', { name: 'English' }).click()

    await expect(
      page.getByRole('heading', { name: 'Choose a year', level: 1 })
    ).toBeVisible()
  })
})
