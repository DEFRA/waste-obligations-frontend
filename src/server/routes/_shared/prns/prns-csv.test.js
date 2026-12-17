import { describe, expect, test } from 'vitest'

import { OBLIGATIONS_COLUMNS, csvHeader, csvRow, csvCell } from './prns-csv.js'

function buildPrnsCsv(prns, locale, columns) {
  return prns.length
    ? csvHeader(locale, columns) +
        prns.map((prn) => csvRow(prn, locale, columns)).join('')
    : ''
}

function buildPrn(overrides = {}) {
  return {
    id: 'a1',
    number: 'PRN-001',
    type: 'PRN',
    status: 'Accepted',
    issuedAt: '2025-03-04T10:00:00.000Z',
    obligationYear: 2025,
    decemberWaste: false,
    material: 'Plastic',
    recyclingProcess: 'Reprocessing',
    tonnage: 12.5,
    accreditationNumber: 'ACC-1',
    additionalNotes: null,
    issuer: { organisationName: 'Reprocessor Ltd' },
    recipient: { displayName: 'Producer Ltd' },
    audit: { acceptedAt: '2025-04-05T09:00:00.000Z', cancelledAt: null },
    ...overrides
  }
}

describe('csvCell', () => {
  test.each([
    [null, ''],
    [undefined, ''],
    [12.5, '12.5'],
    ['plain', 'plain'],
    ['a,b', '"a,b"'],
    ['say "hi"', '"say ""hi"""'],
    ['line\nbreak', '"line\nbreak"'],
    ['=SUM(A1)', "'=SUM(A1)"],
    ['+1', "'+1"],
    ['-1', "'-1"],
    ['@cmd', "'@cmd"]
  ])('writes %j as %j', (value, expected) => {
    expect(csvCell(value)).toBe(expected)
  })
})

describe('buildPrnsCsv', () => {
  test('is empty when there are no PRNs', () => {
    expect(buildPrnsCsv([], 'en')).toBe('')
  })

  test('writes the Packaging columns in English', () => {
    const [header] = buildPrnsCsv([buildPrn()], 'en').split('\r\n')

    expect(header).toBe(
      'PRN or PERN number,PRN or PERN,Status,Issued by,Issued to,Accreditation number,Date issued,December waste,Obligation year,Material,Recycling process,Tonnes,Date accepted,Date cancelled,Issuer note'
    )
  })

  test('writes an accepted PRN as a row', () => {
    const lines = buildPrnsCsv([buildPrn()], 'en').split('\r\n')

    expect(lines[1]).toBe(
      'PRN-001,PRN,Accepted,Reprocessor Ltd,Producer Ltd,ACC-1,04/03/2025,N,2025,Plastic,Reprocessing,12.5,05/04/2025,not cancelled,not provided'
    )
  })

  test('shows the cancelled date only for a cancelled PRN', () => {
    const csv = buildPrnsCsv(
      [
        buildPrn({
          status: 'Cancelled',
          audit: { cancelledAt: '2025-06-07T09:00:00.000Z' }
        })
      ],
      'en'
    )

    expect(csv).toContain(',not accepted,07/06/2025,')
  })

  test('writes December waste, the issuer note and a PERN', () => {
    const csv = buildPrnsCsv(
      [
        buildPrn({
          type: 'PERN',
          decemberWaste: true,
          status: 'AwaitingAcceptance',
          additionalNotes: 'Check, please'
        })
      ],
      'en'
    )

    expect(csv).toContain(',PERN,Awaiting acceptance,')
    expect(csv).toContain(',Y,2025,')
    expect(csv).toContain(',"Check, please"\r\n')
  })

  test('writes the headings and values in Welsh', () => {
    const [header, row] = buildPrnsCsv([buildPrn()], 'cy').split('\r\n')

    expect(header.startsWith('Rhif PRN neu PERN,PRN neu PERN,Statws,')).toBe(
      true
    )
    expect(row).toContain(",Wedi'i dderbyn,")
    expect(row).toContain(',Nage,')
    expect(row).toContain(',heb ei ddarparu')
  })

  describe('values the API may leave out or send unexpectedly', () => {
    const rowOf = (overrides) =>
      buildPrnsCsv([buildPrn(overrides)], 'en')
        .split('\r\n')[1]
        .split(',')

    // Columns: number, type, status, issuedBy, issuedTo, accreditation,
    // dateIssued, decemberWaste, obligationYear, material, process, tonnes,
    // dateAccepted, dateCancelled, note
    test('leaves the material empty when there is none', () => {
      expect(rowOf({ material: null })[9]).toBe('')
    })

    test('writes a material with no translation as it was sent', () => {
      expect(rowOf({ material: 'Slate' })[9]).toBe('Slate')
    })

    test('leaves the issue date empty when there is none', () => {
      expect(rowOf({ issuedAt: null })[6]).toBe('')
    })

    test('writes a status with no translation as it was sent', () => {
      expect(rowOf({ status: 'Pending' })[2]).toBe('Pending')
    })

    test('leaves the status empty when there is none', () => {
      expect(rowOf({ status: undefined })[2]).toBe('')
    })

    test('uses the recipient name when there is no display name', () => {
      expect(rowOf({ recipient: { name: 'Named Ltd' } })[4]).toBe('Named Ltd')
    })

    test('leaves the recipient empty when there is none', () => {
      expect(rowOf({ recipient: null })[4]).toBe('')
    })

    test('writes zero tonnes when the tonnage is missing', () => {
      expect(rowOf({ tonnage: null })[11]).toBe('0')
    })

    test('leaves the accepted date empty when an accepted PRN has no date at all', () => {
      expect(rowOf({ audit: null })[12]).toBe('')
      expect(rowOf({ audit: { acceptedAt: null } })[12]).toBe('')
    })

    test('writes the last update as the accepted date when acceptedAt is null', () => {
      expect(
        rowOf({
          audit: { acceptedAt: null, updatedAt: '2025-06-07T09:00:00.000Z' }
        })[12]
      ).toBe('07/06/2025')
    })

    test('prefers acceptedAt over the last update', () => {
      expect(
        rowOf({
          audit: {
            acceptedAt: '2025-04-05T09:00:00.000Z',
            updatedAt: '2025-06-07T09:00:00.000Z'
          }
        })[12]
      ).toBe('05/04/2025')
    })

    test('writes the last update as the cancelled date when cancelledAt is null', () => {
      expect(
        rowOf({
          status: 'Cancelled',
          audit: { cancelledAt: null, updatedAt: '2025-08-09T09:00:00.000Z' }
        })[13]
      ).toBe('09/08/2025')
    })

    test('prefers cancelledAt over the last update', () => {
      expect(
        rowOf({
          status: 'Cancelled',
          audit: {
            cancelledAt: '2025-06-07T09:00:00.000Z',
            updatedAt: '2025-08-09T09:00:00.000Z'
          }
        })[13]
      ).toBe('07/06/2025')
    })

    test('leaves the cancelled date empty when a cancelled PRN has no date at all', () => {
      expect(rowOf({ status: 'Cancelled', audit: null })[13]).toBe('')
    })

    test('does not use the last update for a PRN that is not cancelled', () => {
      expect(
        rowOf({
          status: 'Accepted',
          audit: {
            acceptedAt: '2025-04-05T09:00:00.000Z',
            cancelledAt: null,
            updatedAt: '2025-08-09T09:00:00.000Z'
          }
        })[13]
      ).toBe('not cancelled')
    })

    test('does not use the last update for a PRN that is not accepted', () => {
      expect(
        rowOf({
          status: 'AwaitingAcceptance',
          audit: { acceptedAt: null, updatedAt: '2025-06-07T09:00:00.000Z' }
        })[12]
      ).toBe('not accepted')
    })

    test('treats a blank issuer note as not provided', () => {
      expect(rowOf({ additionalNotes: '   ' })[14]).toBe('not provided')
    })
  })

  test('ends every line with CRLF', () => {
    expect(buildPrnsCsv([buildPrn()], 'en').endsWith('\r\n')).toBe(true)
  })

  describe('with the Manage Obligations columns', () => {
    const build = (prns) => buildPrnsCsv(prns, 'en', OBLIGATIONS_COLUMNS)

    test('writes only the columns of the download, in order', () => {
      const [header] = build([buildPrn()]).split('\r\n')

      expect(header).toBe(
        'PRN or PERN number,PRN or PERN,Status,Issued by,Issued to,Accreditation number,December waste,Material,Recycling process,Tonnes,Date accepted,Date cancelled,Issuer note'
      )
    })

    test('writes an accepted PRN without the issue date or obligation year', () => {
      const lines = build([buildPrn()]).split('\r\n')

      expect(lines[1]).toBe(
        'PRN-001,PRN,Accepted,Reprocessor Ltd,Producer Ltd,ACC-1,N,Plastic,Reprocessing,12.5,05/04/2025,not cancelled,not provided'
      )
    })

    test('writes the placeholders for a PRN that is not accepted or cancelled and has no note', () => {
      const lines = build([
        buildPrn({ status: 'AwaitingAcceptance', audit: {} })
      ]).split('\r\n')

      expect(lines[1]).toContain(',not accepted,not cancelled,not provided')
    })
  })
})

describe('the material column', () => {
  const BEFORE_FIBRE_LAUNCH = '2026-04-12T23:59:59Z'
  const AT_FIBRE_LAUNCH = '2026-04-13T00:00:00Z'

  // The material column alone, unquoted.
  const materialOf = (locale, overrides) =>
    buildPrnsCsv([buildPrn(overrides)], locale, ['material'])
      .split('\r\n')[1]
      .replace(/^"(.*)"$/, '$1')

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
  ])('names %s as the PRNs list does', (material, english, welsh) => {
    expect(materialOf('en', { material })).toBe(english)
    expect(materialOf('cy', { material })).toBe(welsh)
  })

  test.each([
    ['the second before the fibre launch', BEFORE_FIBRE_LAUNCH],
    ['an unknown date', null]
  ])('names paper issued at %s as including fibre', (_label, issuedAt) => {
    expect(materialOf('en', { material: 'Paper', issuedAt })).toBe(
      'Paper, board or fibre-based composite material'
    )
    expect(materialOf('cy', { material: 'Paper', issuedAt })).toBe(
      "Papur, bwrdd neu ddeunydd cyfansawdd sy'n seiliedig ar ffeibrau"
    )
  })

  test.each([AT_FIBRE_LAUNCH, '2026-11-19T10:00:00+00:00'])(
    'names paper issued at %s as paper or board',
    (issuedAt) => {
      expect(materialOf('en', { material: 'Paper', issuedAt })).toBe(
        'Paper or board'
      )
      expect(materialOf('cy', { material: 'Paper', issuedAt })).toBe(
        'Papur neu fwrdd'
      )
    }
  )
})
