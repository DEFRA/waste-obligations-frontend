import { describe, expect, test } from 'vitest'

import {
  canonicalMaterial,
  countsTowardsMaterial,
  countsTowardsMaterialName,
  noteMaterialName
} from './prn-material-names.js'

const LONG_PAPER = 'Paper, board or fibre-based composite material'
const LONG_PAPER_CY =
  "Papur, bwrdd neu ddeunydd cyfansawdd sy'n seiliedig ar ffeibrau"

const BEFORE_FIBRE_LAUNCH = '2026-04-12T23:59:59Z'
const AT_FIBRE_LAUNCH = '2026-04-13T00:00:00Z'

describe('canonicalMaterial', () => {
  test.each([
    ['Paper', 'Paper'],
    ['paper', 'Paper'],
    ['PAPER', 'Paper'],
    ['Fibre', 'Fibre'],
    ['fibre', 'Fibre'],
    ['Fiber', 'Fibre'],
    ['Plastic', 'Plastic'],
    ['plastic', 'plastic'],
    ['', ''],
    [undefined, undefined]
  ])('reads %s as %s', (material, expected) => {
    expect(canonicalMaterial(material)).toBe(expected)
  })
})

describe('noteMaterialName', () => {
  test.each([
    ['Aluminium', 'Aluminium', 'Alwminiwm'],
    [
      'Fibre',
      'Fibre-based composite material',
      "Deunydd cyfansawdd sy'n seiliedig ar ffibr"
    ],
    ['Glass', 'Glass other', 'Gwydr arall'],
    ['GlassRemelt', 'Glass re-melt', 'Gwydr aildoddi'],
    ['Plastic', 'Plastic', 'Plastig'],
    ['Steel', 'Steel', 'Dur'],
    ['Wood', 'Wood', 'Pren']
  ])('names %s whenever it was issued', (material, english, welsh) => {
    for (const issuedAt of [BEFORE_FIBRE_LAUNCH, AT_FIBRE_LAUNCH]) {
      expect(noteMaterialName('en', { material, issuedAt })).toBe(english)
      expect(noteMaterialName('cy', { material, issuedAt })).toBe(welsh)
    }
  })

  test.each([
    ['the second before the fibre launch', BEFORE_FIBRE_LAUNCH],
    ['an unknown date', undefined]
  ])('names paper issued at %s as including fibre', (_label, issuedAt) => {
    const prn = { material: 'Paper', issuedAt }

    expect(noteMaterialName('en', prn)).toBe(LONG_PAPER)
    expect(noteMaterialName('cy', prn)).toBe(LONG_PAPER_CY)
  })

  test.each([AT_FIBRE_LAUNCH, '2026-11-19T10:00:00+00:00'])(
    'names paper issued at %s as paper or board',
    (issuedAt) => {
      const prn = { material: 'Paper', issuedAt }

      expect(noteMaterialName('en', prn)).toBe('Paper or board')
      expect(noteMaterialName('cy', prn)).toBe('Papur neu fwrdd')
    }
  )

  test.each(['paper', 'PAPER'])(
    'names a variant %s as paper, by when it was issued',
    (material) => {
      expect(
        noteMaterialName('en', { material, issuedAt: BEFORE_FIBRE_LAUNCH })
      ).toBe(LONG_PAPER)
      expect(
        noteMaterialName('en', { material, issuedAt: AT_FIBRE_LAUNCH })
      ).toBe('Paper or board')
    }
  )

  test.each(['fibre', 'Fiber'])(
    'names a variant %s as fibre-based composite whenever it was issued',
    (material) => {
      for (const issuedAt of [BEFORE_FIBRE_LAUNCH, AT_FIBRE_LAUNCH]) {
        expect(noteMaterialName('en', { material, issuedAt })).toBe(
          'Fibre-based composite material'
        )
      }
    }
  )

  test.each(['Copper', 'toString', '', undefined])(
    'has no name for %s',
    (material) => {
      expect(noteMaterialName('en', { material })).toBeUndefined()
    }
  )
})

describe('countsTowardsMaterialName', () => {
  test.each(['Paper', 'Fibre', 'paper', 'Fiber'])(
    'groups %s with paper and fibre',
    (material) => {
      expect(countsTowardsMaterial(material)).toBe('Paper')
      expect(countsTowardsMaterialName('en', material)).toBe(LONG_PAPER)
      expect(countsTowardsMaterialName('cy', material)).toBe(LONG_PAPER_CY)
    }
  )

  test.each([
    ['Aluminium', 'Aluminium'],
    ['Glass', 'Glass other'],
    ['GlassRemelt', 'Glass re-melt'],
    ['Plastic', 'Plastic'],
    ['Steel', 'Steel'],
    ['Wood', 'Wood']
  ])('names %s as itself', (material, name) => {
    expect(countsTowardsMaterial(material)).toBe(material)
    expect(countsTowardsMaterialName('en', material)).toBe(name)
  })

  test.each(['Copper', '', undefined])('has no name for %s', (material) => {
    expect(countsTowardsMaterialName('en', material)).toBeUndefined()
  })
})
