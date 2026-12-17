import Joi from 'joi'
import { prnSchema } from './schemas/waste-obligations.schemas.js'

function exportFieldSchema(field) {
  const schema = prnSchema.extract(field).required()
  return field === 'issuedAt' || field.startsWith('audit.')
    ? schema.isoDate()
    : schema
}

// Resolve only paths from the public PRN schema, once per download.
function rowDecoder(fields, year) {
  const paths = fields.map((field) => field.split('.'))
  const schema = Joi.object(
    Object.fromEntries(fields.map((field) => [field, exportFieldSchema(field)]))
  ).strict()

  return (values) => {
    if (values.length !== fields.length) {
      throw new Error('Unexpected PRN export row width')
    }
    const row = Object.fromEntries(fields.map((field, i) => [field, values[i]]))
    if (schema.validate(row).error || row.obligationYear !== year) {
      throw new Error('Invalid PRN export row')
    }

    const note = {}
    paths.forEach(([key, property], index) => {
      if (property) {
        note[key] ??= {}
        note[key][property] = values[index]
      } else {
        note[key] = values[index]
      }
    })
    return note
  }
}

function parseRecord(line) {
  try {
    return JSON.parse(line)
  } catch {
    // A JSON syntax error can include the contents of an issuer note.
    throw new Error('Malformed PRN export record')
  }
}

async function* records(body) {
  let pending = ''
  for await (const chunk of body.pipeThrough(
    new TextDecoderStream('utf-8', { fatal: true })
  )) {
    const lines = (pending + chunk).split('\n')
    pending = lines.pop()
    for (const line of lines) {
      yield parseRecord(line)
    }
  }
  if (pending) {
    throw new Error('Incomplete PRN export record')
  }
}

export async function* readPrnExport(body, fields, year) {
  const decode = rowDecoder(fields, year)
  let count = 0
  let header = false
  let complete = false
  for await (const record of records(body)) {
    if (complete) {
      throw new Error('Unexpected data after PRN export')
    }
    if (!header) {
      if (JSON.stringify(record) !== JSON.stringify(fields)) {
        throw new Error('Unexpected PRN export columns')
      }
      header = true
    } else if (Array.isArray(record)) {
      yield decode(record)
      count++
    } else if (record?.count === count) {
      complete = true
    } else {
      throw new Error('Unexpected PRN export count')
    }
  }
  if (!complete) {
    throw new Error('Incomplete PRN export')
  }
}
