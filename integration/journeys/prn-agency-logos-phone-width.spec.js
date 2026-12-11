import { expect, test } from '../fixtures/test.js'

import {
  CSOC_AWAITING_ACCEPTANCE_PRN_ID,
  CSOC_PERN_REJECT_SCENARIO,
  CSOC_REJECT_FLOW_PRN_ID,
  csoPrnPath
} from '../fixtures/csoc-scenario.js'
import {
  INTEGRATION_OBLIGATION_YEAR,
  PRODUCER_ACCEPTED_PRN_ID,
  PRODUCER_AWAITING_ACCEPTANCE_PRN_ID,
  PRODUCER_DECEMBER_WASTE_PRN_ID,
  producerPrnPath
} from '../fixtures/producer-scenario.js'
import { visitAuthenticatedPath } from '../helpers/auth.js'
import { answerRejectQuestion } from '../helpers/prn-confirm-reject.js'
import { expectRejectionConfirmation } from '../helpers/prn-rejection.js'
import { resetWireMockScenario } from '../helpers/wiremock-scenarios.js'

// A common phone width; the page must fit it with all four logos inside.
const PHONE = { width: 390, height: 844 }

// The logos are 4% of the row's width where it is narrow, about 14px here.
const MIN_LOGO_HEIGHT = 12

const pages = [
  {
    name: 'producer, awaiting acceptance',
    statusTag: 'Awaiting acceptance',
    path: producerPrnPath(PRODUCER_AWAITING_ACCEPTANCE_PRN_ID)
  },
  {
    name: 'producer, December waste',
    statusTag: 'Awaiting acceptance',
    decemberWaste: 'Yes',
    path: producerPrnPath(PRODUCER_DECEMBER_WASTE_PRN_ID)
  },
  {
    // The confirmation after accepting is the accepted note with this flag.
    name: 'producer, accepted confirmation',
    statusTag: 'Accepted',
    confirmed: true,
    path: producerPrnPath(PRODUCER_ACCEPTED_PRN_ID)
  },
  {
    name: 'compliance scheme, awaiting acceptance',
    statusTag: 'Awaiting acceptance',
    path: csoPrnPath(CSOC_AWAITING_ACCEPTANCE_PRN_ID)
  }
]

// Every logo, the Natural Resources Wales one last, is inside the screen, and
// nothing makes the page scroll sideways.
async function expectLogosFitPhone(page) {
  const logos = page.locator('.prn-logos-items img.prn-logo:not(.prn-pdf-logo)')
  await expect(logos).toHaveCount(4)
  // Wait for the images, so the boxes are the loaded ones.
  await expect
    .poll(() =>
      logos.evaluateAll((images) =>
        images.every((image) => image.complete && image.naturalWidth > 0)
      )
    )
    .toBe(true)
  const boxes = await logos.evaluateAll((images) =>
    images.map((image) => {
      const box = image.getBoundingClientRect()
      return {
        agency: image.className.match(/prn-logo--(\w+)/)[1],
        left: box.left,
        right: box.right,
        width: box.width,
        height: box.height,
        loaded: image.complete && image.naturalWidth > 0
      }
    })
  )

  expect(boxes.map(({ agency }) => agency)).toEqual([
    'ea',
    'niea',
    'sepa',
    'nrw'
  ])
  for (const { agency, left, right, width, loaded } of boxes) {
    expect(loaded, `${agency} image loaded`).toBe(true)
    expect(width, `${agency} width`).toBeGreaterThan(0)
    expect(left, agency).toBeGreaterThanOrEqual(0)
    expect(right, agency).toBeLessThanOrEqual(PHONE.width)
  }

  // The logos stay readable, share one height and do not overlap.
  for (const { agency, height } of boxes) {
    expect(height, `${agency} height`).toBeGreaterThanOrEqual(MIN_LOGO_HEIGHT)
    expect(height, `${agency} height`).toBeCloseTo(boxes[0].height, 0)
  }
  for (let index = 1; index < boxes.length; index++) {
    expect(boxes[index].left, boxes[index].agency).toBeGreaterThanOrEqual(
      boxes[index - 1].right
    )
  }

  const pageWidth = await page.evaluate(
    () => document.documentElement.scrollWidth
  )
  expect(pageWidth).toBeLessThanOrEqual(PHONE.width)
}

// Every note page shares one template and one logo row, so a few pages that
// differ most in content stand for the rest: the producer's awaiting acceptance
// note, the December waste note, the confirmation after accepting, the
// compliance scheme's note, and (below) a PERN and its rejection confirmation.
// Notes in other states, including cancelled ones and the scheme's accepted and
// rejected ones, rely on the shared template.
for (const {
  name,
  path,
  statusTag,
  decemberWaste = 'No',
  confirmed = false
} of pages) {
  test(`fits the agency logos and the page on a phone-width screen: ${name}`, async ({
    page
  }) => {
    await page.setViewportSize(PHONE)
    await visitAuthenticatedPath(
      page,
      `${path}?year=${INTEGRATION_OBLIGATION_YEAR}${confirmed ? '&confirmed=1' : ''}`
    )
    if (confirmed) {
      await expect(
        page.locator('.govuk-notification-banner--success')
      ).toBeVisible()
    }

    // The page shows the state the test is named for.
    await expect(
      page.locator('.govuk-tag').getByText(statusTag, { exact: true })
    ).toBeVisible()
    await expect(page.locator('[id="december waste_"]')).toHaveText(
      decemberWaste
    )

    await expectLogosFitPhone(page)
  })
}

// A PERN differs from a PRN in its wording, and the rejection confirmation adds
// a banner above the note. The confirmation pages that ask the question have no
// logo row, so the one after rejecting is the confirmation view to check.
test('fits the agency logos and the page on a phone-width screen: a PERN and its rejection confirmation', async ({
  page,
  request
}) => {
  const year = INTEGRATION_OBLIGATION_YEAR
  await resetWireMockScenario(request, CSOC_PERN_REJECT_SCENARIO)

  try {
    await page.setViewportSize(PHONE)
    await visitAuthenticatedPath(
      page,
      `${csoPrnPath(CSOC_REJECT_FLOW_PRN_ID)}?year=${year}`
    )
    await expect(
      page.locator('.govuk-tag').getByText('Awaiting acceptance', {
        exact: true
      })
    ).toBeVisible()
    await expect(
      page.getByRole('button', { name: 'Reject this PERN', exact: true })
    ).toBeVisible()
    await expectLogosFitPhone(page)

    await page
      .getByRole('button', { name: 'Reject this PERN', exact: true })
      .click()
    await answerRejectQuestion(page, 'Yes, reject this PERN')
    await expectRejectionConfirmation(page, { type: 'PERN', year })
    await expectLogosFitPhone(page)
  } finally {
    await resetWireMockScenario(request, CSOC_PERN_REJECT_SCENARIO)
  }
})
