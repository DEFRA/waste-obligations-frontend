import { expect, test } from '../fixtures/test.js'

import { csoPrnsPath } from '../fixtures/csoc-scenario.js'
import {
  INTEGRATION_OBLIGATION_YEAR,
  producerPrnsPath
} from '../fixtures/producer-scenario.js'
import { visitAuthenticatedPath } from '../helpers/auth.js'

// The narrowest screen GOV.UK Design System pages are expected to work at.
const NARROW_PHONE = { width: 320, height: 800 }
const DESKTOP = { width: 1024, height: 800 }

// The producer's notes are in three materials, the compliance scheme's in one.
const selections = [
  { name: 'producer', path: producerPrnsPath(), materials: 3 },
  { name: 'compliance scheme', path: csoPrnsPath(), materials: 1 }
]

// What a user would have to scroll the page sideways to reach: the page itself
// when it is wider than the screen, and anything outside the tables' scroll
// areas that ends beyond the screen's right edge. Each table has its own area.
async function measureLayout(page) {
  return page.evaluate(() => {
    const screenWidth = document.documentElement.clientWidth
    const tableAreas = [...document.querySelectorAll('main .app-table-scroll')]

    return {
      pageOverflow: document.documentElement.scrollWidth - screenWidth,
      tableAreas: tableAreas.map((area) => ({
        name: area.getAttribute('aria-label'),
        areaWidth: area.clientWidth,
        tableWidth: area.scrollWidth
      })),
      pastTheEdge: [...document.querySelectorAll('main *')]
        .filter((element) => !element.closest('.app-table-scroll'))
        .filter(
          (element) => element.getBoundingClientRect().right > screenWidth + 1
        )
        .map(
          (element) => `${element.tagName.toLowerCase()}.${element.className}`
        )
    }
  })
}

async function openCheckSelection(page, path, viewport) {
  await page.setViewportSize(viewport)
  await visitAuthenticatedPath(
    page,
    `${path}?year=${INTEGRATION_OBLIGATION_YEAR}`
  )

  const checkboxes = page.getByRole('checkbox')
  await expect(checkboxes.first()).toBeVisible()
  for (const checkbox of await checkboxes.all()) {
    await checkbox.check()
  }

  await page
    .getByRole('button', { name: 'Accept selected PRNs and PERNs' })
    .click()
  await expect(
    page.getByRole('heading', {
      name: 'Check your selection before accepting',
      level: 1
    })
  ).toBeVisible()
}

for (const { name, path, materials } of selections) {
  test.describe(`${name} check your selection layout`, () => {
    test('on a 320px screen only the tables scroll sideways', async ({
      page
    }) => {
      await openCheckSelection(page, path, NARROW_PHONE)

      const layout = await measureLayout(page)

      expect(layout.tableAreas).toHaveLength(materials)
      for (const area of layout.tableAreas) {
        expect(area.tableWidth).toBeGreaterThan(area.areaWidth)
      }
      expect(layout.pageOverflow).toBeLessThanOrEqual(0)
      expect(layout.pastTheEdge).toEqual([])
    })

    // The shared footer is not part of this page's content, so only the page's
    // own content is measured here.
    test('on a 320px screen with the text size doubled the page content fits outside the tables', async ({
      page
    }) => {
      await openCheckSelection(page, path, NARROW_PHONE)
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '200%'
      })

      const layout = await measureLayout(page)

      expect(layout.tableAreas).toHaveLength(materials)
      expect(layout.pastTheEdge).toEqual([])
    })

    test('each table scroll area can be reached with the keyboard and is named by its material', async ({
      page
    }) => {
      await openCheckSelection(page, path, NARROW_PHONE)

      const areas = page.locator('main .app-table-scroll')
      await expect(areas).toHaveCount(materials)
      for (const area of await areas.all()) {
        const caption = await area.locator('caption').innerText()
        await expect(area).toHaveAttribute('role', 'region')
        await expect(area).toHaveAttribute('tabindex', '0')
        await expect(area).toHaveAccessibleName(caption.trim())
      }
    })

    test('on a desktop screen neither the page nor the tables scroll sideways', async ({
      page
    }) => {
      await openCheckSelection(page, path, DESKTOP)

      const layout = await measureLayout(page)

      expect(layout.tableAreas).toHaveLength(materials)
      expect(layout.pageOverflow).toBeLessThanOrEqual(0)
      // Allow a pixel for the browser rounding the table's width.
      for (const area of layout.tableAreas) {
        expect(area.tableWidth).toBeLessThanOrEqual(area.areaWidth + 1)
      }
    })
  })
}
