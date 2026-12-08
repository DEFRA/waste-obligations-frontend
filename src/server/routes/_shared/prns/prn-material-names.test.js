import { describe, expect, test } from 'vitest'

import {
  countsTowardsMaterial,
  countsTowardsMaterialName,
  noteMaterialName
} from './prn-material-names.js'

const LONG_PAPER = 'Paper, board or fibre-based composite material'
const LONG_PAPER_CY =
  "Papur, bwrdd neu ddeunydd cyfansawdd sy'n seiliedig ar ffeibrau"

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
    ['Paper', LONG_PAPER, LONG_PAPER_CY],
    ['Plastic', 'Plastic', 'Plastig'],
    ['Steel', 'Steel', 'Dur'],
    ['Wood', 'Wood', 'Pren']
  ])('names %s', (material, english, welsh) => {
    expect(noteMaterialName('en', { material })).toBe(english)
    expect(noteMaterialName('cy', { material })).toBe(welsh)
  })

  test.each(['Copper', 'toString', '', undefined])(
    'has no name for %s',
    (material) => {
      expect(noteMaterialName('en', { material })).toBeUndefined()
    }
  )
})

describe('countsTowardsMaterialName', () => {
  test.each(['Paper', 'Fibre'])(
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
