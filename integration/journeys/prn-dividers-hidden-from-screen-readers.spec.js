import { expect, test } from '../fixtures/test.js'

import {
  CSOC_AWAITING_ACCEPTANCE_PRN_ID,
  csoPrnPath,
  csoPrnsPath
} from '../fixtures/csoc-scenario.js'
import {
  INTEGRATION_OBLIGATION_YEAR,
  PRODUCER_ACCEPTED_PRN_ID,
  PRODUCER_AWAITING_ACCEPTANCE_PRN_ID,
  PRODUCER_REJECTED_PRN_ID,
  producerPrnPath,
  producerPrnsPath
} from '../fixtures/producer-scenario.js'
import { visitAuthenticatedPath } from '../helpers/auth.js'

const year = INTEGRATION_OBLIGATION_YEAR

const pages = [
  { name: 'producer PRN list', path: `${producerPrnsPath()}?year=${year}` },
  { name: 'CSO PRN list', path: `${csoPrnsPath()}?year=${year}` },
  {
    name: 'producer PRN awaiting acceptance',
    path: `${producerPrnPath(PRODUCER_AWAITING_ACCEPTANCE_PRN_ID)}?year=${year}`
  },
  {
    name: 'producer PRN accepted',
    path: `${producerPrnPath(PRODUCER_ACCEPTED_PRN_ID)}?year=${year}`
  },
  {
    name: 'producer PRN rejected',
    path: `${producerPrnPath(PRODUCER_REJECTED_PRN_ID)}?year=${year}`
  },
  {
    name: 'CSO PRN awaiting acceptance',
    path: `${csoPrnPath(CSOC_AWAITING_ACCEPTANCE_PRN_ID)}?year=${year}`
  }
]

test.describe('Dividers on the PRN pages', () => {
  // Welsh and every status are covered by the route tests; the journey proves
  // the real stack serves the markup, so one language is enough.
  for (const language of ['en']) {
    for (const { name, path } of pages) {
      test(`are hidden from screen readers and still shown: ${name} (${language})`, async ({
        page
      }) => {
        await visitAuthenticatedPath(page, `${path}&lang=${language}`)

        // The PRN page also holds a copy of its rows for the PDF, which is not displayed.
        const dividers = page.locator('main hr')
        const count = await dividers.count()
        expect(count).toBeGreaterThan(0)

        for (let index = 0; index < count; index += 1) {
          await expect(dividers.nth(index)).toHaveAttribute(
            'aria-hidden',
            'true'
          )
        }

        await expect(dividers.locator('visible=true').first()).toBeVisible()
      })
    }
  }
})
