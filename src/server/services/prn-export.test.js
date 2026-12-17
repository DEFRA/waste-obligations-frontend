import { describe, expect, test, vi } from 'vitest'
import {
  ALL_COLUMNS,
  OBLIGATIONS_COLUMNS,
  csvRow,
  prnExportFields
} from '#/server/routes/_shared/prns/prns-csv.js'
import { WasteObligationsApiService } from './waste-obligations-api.service.js'
import { readPrnExport } from './prn-export.js'

const fields = prnExportFields()
const row = [
  'A',
  'PERN',
  'Accepted',
  'Gŵyl',
  'Scheme',
  'ACC',
  '2026-03-10',
  false,
  2026,
  'Paper',
  'R4',
  12,
  '2026-03-11',
  null,
  '=test,\n"note"'
]
const encode = (...records) =>
  records.map((r) => JSON.stringify(r) + '\n').join('')
const body = (text) => new Response(text).body
const read = (text) => Array.fromAsync(readPrnExport(body(text), fields, 2026))

describe('compact PRN exports', () => {
  test('requests the displayed order plus material and year dependencies', () => {
    expect(prnExportFields(OBLIGATIONS_COLUMNS)).toEqual([
      'number',
      'type',
      'status',
      'issuedBy',
      'issuedTo',
      'accreditationNumber',
      'decemberWaste',
      'material',
      'recyclingProcess',
      'tonnage',
      'acceptedAt',
      'cancelledAt',
      'issuerNote',
      'issuedAt',
      'obligationYear'
    ])
    expect(prnExportFields(['material', 'dateIssued'])).toEqual([
      'material',
      'issuedAt',
      'obligationYear'
    ])
  })
  test('decodes split UTF-8, translates and escapes values before the last chunk arrives', async () => {
    let source
    const stream = new ReadableStream({
      start(controller) {
        source = controller
      }
    })
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(stream, {
        headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8' }
      })
    )
    const api = new WasteObligationsApiService({
      authMode: 'none',
      baseUrl: 'http://localhost:8080',
      fetchImpl
    })
    const notes = api.exportOrganisationPrns('org', 2026, fields)
    for (const byte of new TextEncoder().encode(encode(fields, row))) {
      source.enqueue(Uint8Array.of(byte))
    }
    const { value } = await notes.next()
    expect(csvRow(value, 'cy', ALL_COLUMNS)).toContain(
      "Wedi'i dderbyn,Gŵyl,Scheme"
    )
    expect(csvRow(value, 'en')).toContain(
      '"Paper, board or fibre-based composite material"'
    )
    expect(csvRow(value, 'en')).toContain('"\'=test,\n""note"""')
    const [url, init] = fetchImpl.mock.calls[0]
    expect(new URL(url).pathname).toBe('/organisations/org/prns/export')
    expect(Object.fromEntries(new URL(url).searchParams)).toEqual({
      obligationYear: '2026',
      fields: fields.join(',')
    })
    expect(init.headers.Accept).toBe('application/x-ndjson')
    source.enqueue(new TextEncoder().encode(encode({ count: 1 })))
    source.close()
    expect((await notes.next()).done).toBe(true)
  })
  test('reads a subset in the requested order without requiring unused columns', async () => {
    const selected = prnExportFields(['tonnes', 'prnOrPernNumber'])
    const stream = body(
      encode(selected, [17, 'A', '2026-03-10', 2026], { count: 1 })
    )
    const [note] = await Array.fromAsync(readPrnExport(stream, selected, 2026))
    expect(csvRow(note, 'en', ['tonnes', 'prnOrPernNumber'])).toBe('17,A\r\n')
  })

  test('rejects ordinary JSON responses', async () => {
    const api = new WasteObligationsApiService({
      authMode: 'none',
      baseUrl: 'http://localhost:8080',
      fetchImpl: async () => Response.json({})
    })
    await expect(
      api.exportOrganisationPrns('org', 2026, fields).next()
    ).rejects.toThrow('content type')
  })
  test('accepts a complete empty result', async () => {
    expect(await read(encode(fields, { count: 0 }))).toEqual([])
  })
  test.each([
    ['', 'Incomplete'],
    ['invalid JSON\n', 'Malformed'],
    [encode(fields, row), 'Incomplete'],
    [encode(fields, { count: 0 }).trimEnd(), 'Incomplete'],
    [encode([...fields].reverse()), 'columns'],
    [encode(fields, row.slice(1)), 'width'],
    [encode(fields, row.with(8, 2027)), 'Invalid'],
    [encode(fields, row.with(11, '12')), 'Invalid'],
    [encode(fields, row, { count: 0 }), 'count'],
    [encode(fields, { count: 0 }, row), 'after']
  ])('rejects invalid data %#', async (text, message) => {
    await expect(read(text)).rejects.toThrow(message)
  })
})
