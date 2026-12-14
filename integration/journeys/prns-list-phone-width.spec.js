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

const lists = [
  { name: 'producer', path: producerPrnsPath() },
  { name: 'compliance scheme', path: csoPrnsPath() }
]

// What a user would have to scroll the page sideways to reach: the page itself
// when it is wider than the screen, and anything outside the table that ends
// beyond the screen's right edge. The table has its own scroll area.
async function measureLayout(page) {
  return page.evaluate(() => {
    const screenWidth = document.documentElement.clientWidth
    const tableArea = document.querySelector('.app-table-scroll')
    return {
      pageOverflow: document.documentElement.scrollWidth - screenWidth,
      tableAreaWidth: tableArea.clientWidth,
      tableWidth: tableArea.scrollWidth,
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

async function openList(page, path, viewport) {
  await page.setViewportSize(viewport)
  await visitAuthenticatedPath(
    page,
    `${path}?year=${INTEGRATION_OBLIGATION_YEAR}`
  )
  await expect(page.getByRole('checkbox').first()).toBeVisible()
}

for (const { name, path } of lists) {
  test.describe(`${name} PRNs list layout`, () => {
    test('on a 320px screen only the table scrolls sideways', async ({
      page
    }) => {
      await openList(page, path, NARROW_PHONE)

      const layout = await measureLayout(page)

      expect(layout.tableWidth).toBeGreaterThan(layout.tableAreaWidth)
      expect(layout.pageOverflow).toBeLessThanOrEqual(0)
      expect(layout.pastTheEdge).toEqual([])
    })

    test('the sort and filter drop-downs fit a 320px screen', async ({
      page
    }) => {
      await openList(page, path, NARROW_PHONE)

      const screenWidth = page.viewportSize().width
      for (const name of ['Sort by', 'Filter by']) {
        const box = await page.getByLabel(name).boundingBox()
        expect(box.x + box.width).toBeLessThanOrEqual(screenWidth)
      }
    })

    test('the sort and filter drop-downs fit a 320px screen with the text size doubled', async ({
      page
    }) => {
      await openList(page, path, NARROW_PHONE)
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '200%'
      })

      const screenWidth = page.viewportSize().width
      for (const name of ['Sort by', 'Filter by']) {
        const box = await page.getByLabel(name).boundingBox()
        expect(box.x + box.width).toBeLessThanOrEqual(screenWidth)
      }
    })

    test('on a desktop screen neither the page nor the table scrolls sideways', async ({
      page
    }) => {
      await openList(page, path, DESKTOP)

      const layout = await measureLayout(page)

      expect(layout.pageOverflow).toBeLessThanOrEqual(0)
      expect(layout.tableWidth).toBeLessThanOrEqual(layout.tableAreaWidth)
    })
  })
}
