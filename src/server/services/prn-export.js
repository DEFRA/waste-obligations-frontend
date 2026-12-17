import Joi from 'joi'
import {
  prnStatusSchema,
  prnTypeSchema
} from './schemas/waste-obligations.schemas.js'

const optionalText = Joi.string().allow(null, '')
const date = Joi.string().isoDate()
const schema = Joi.object({
  number: Joi.string(),
  type: prnTypeSchema,
  status: prnStatusSchema,
  issuedBy: Joi.string(),
  issuedTo: Joi.string(),
  accreditationNumber: Joi.string(),
  issuedAt: date,
  decemberWaste: Joi.boolean(),
  obligationYear: Joi.number().integer().required(),
  material: Joi.string(),
  recyclingProcess: optionalText,
  tonnage: Joi.number().integer().min(0),
  acceptedAt: date.allow(null),
  cancelledAt: date.allow(null),
  issuerNote: optionalText
}).strict()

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

function asNote(fields, values, year) {
  if (values.length !== fields.length) {
    throw new Error('Unexpected PRN export row width')
  }
  const row = Object.fromEntries(fields.map((field, i) => [field, values[i]]))
  if (schema.validate(row).error || row.obligationYear !== year) {
    throw new Error('Invalid PRN export row')
  }
  return {
    ...row,
    issuer: { organisationName: row.issuedBy },
    recipient: { displayName: row.issuedTo },
    additionalNotes: row.issuerNote,
    audit: { acceptedAt: row.acceptedAt, cancelledAt: row.cancelledAt }
  }
}

export async function* readPrnExport(body, fields, year) {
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
      yield asNote(fields, record, year)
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
