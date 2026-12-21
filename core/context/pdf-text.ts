// Zero-dependency PDF text extractor for Context & Radar file drops:
// Decompresses FlateDecode page streams via node:zlib and extracts text from
// standard PDF Tj / TJ / ' / " text-showing operators, plus literal & hex
// strings. If a PDF is a scanned image with no embedded text stream, throws a
// clear PdfExtractError explaining to OCR or paste text.
import { inflateRawSync, inflateSync } from 'node:zlib'

export class PdfExtractError extends Error {}

function decodePdfLiteral(raw: string): string {
  let out = ''
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]!
    if (ch !== '\\') {
      out += ch
      continue
    }
    const next = raw[++i]
    if (next === undefined) break
    if (next === 'n') out += '\n'
    else if (next === 'r') out += '\r'
    else if (next === 't') out += '\t'
    else if (next === 'b') out += '\b'
    else if (next === 'f') out += '\f'
    else if (next === '(' || next === ')' || next === '\\') out += next
    else if (next === '\r' || next === '\n') {
      if (next === '\r' && raw[i + 1] === '\n') i++
    } else if (next >= '0' && next <= '7') {
      let oct = next
      for (let k = 0; k < 2 && i + 1 < raw.length && raw[i + 1]! >= '0' && raw[i + 1]! <= '7'; k++) {
        oct += raw[++i]!
      }
      out += String.fromCharCode(parseInt(oct, 8))
    } else {
      out += next
    }
  }
  return out
}

function decodePdfHex(hex: string): string {
  const clean = hex.replace(/\s+/g, '')
  const padded = clean.length % 2 === 1 ? `${clean}0` : clean
  const bytes = Buffer.from(padded, 'hex')
  // UTF-16BE BOM (FE FF)
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let s = ''
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      s += String.fromCharCode((bytes[i]! << 8) | bytes[i + 1]!)
    }
    return s
  }
  return bytes.toString('latin1')
}

function extractTextFromContentStream(streamText: string): string {
  const pieces: string[] = []
  const btBlocks = streamText.match(/BT[\s\S]*?ET/g)
  const sources = btBlocks?.length ? btBlocks : [streamText]

  for (const block of sources) {
    // Match TJ arrays: [(abc) -120 (def) <0041>] TJ
    const tjArrayRe = /\[([^\]]*)\]\s*TJ/g
    let m: RegExpExecArray | null
    while ((m = tjArrayRe.exec(block)) !== null) {
      const inner = m[1]!
      let line = ''
      const tokenRe = /\((?:\\.|[^\\)])*\)|<([0-9A-Fa-f\s]+)>/g
      let tm: RegExpExecArray | null
      while ((tm = tokenRe.exec(inner)) !== null) {
        if (tm[1] !== undefined) line += decodePdfHex(tm[1])
        else line += decodePdfLiteral(tm[0].slice(1, -1))
      }
      if (line.trim()) pieces.push(line)
    }

    // Match simple literal/hex Tj, ', " operators (outside TJ arrays)
    const stripped = block.replace(/\[[^\]]*\]\s*TJ/g, ' ')
    const singleRe = /(?:\(((?:\\.|[^\\)])*)\)|<([0-9A-Fa-f\s]+)>)\s*(?:Tj|'|\")/g
    while ((m = singleRe.exec(stripped)) !== null) {
      const text = m[2] !== undefined ? decodePdfHex(m[2]) : decodePdfLiteral(m[1] ?? '')
      if (text.trim()) pieces.push(text)
    }
  }
  return pieces.join('\n')
}

/** Extracts readable text from a PDF buffer (up to 10 MB). */
export function extractPdfText(buf: Buffer): string {
  if (!buf || buf.length < 8) throw new PdfExtractError('PDF file is empty.')
  if (buf.length > 10 * 1024 * 1024) throw new PdfExtractError('PDF files can be up to 10 MB.')
  if (!buf.subarray(0, 16).toString('latin1').includes('%PDF-')) {
    throw new PdfExtractError('That file does not look like a valid PDF.')
  }

  const raw = buf.toString('latin1')
  const chunks: string[] = []
  let pos = 0

  while (pos < raw.length) {
    const start = raw.indexOf('stream', pos)
    if (start === -1) break
    const headerSlice = raw.slice(Math.max(0, start - 300), start)
    let dataStart = start + 6
    if (raw[dataStart] === '\r' && raw[dataStart + 1] === '\n') dataStart += 2
    else if (raw[dataStart] === '\n' || raw[dataStart] === '\r') dataStart += 1
    else {
      pos = start + 6
      continue
    }

    const end = raw.indexOf('endstream', dataStart)
    if (end === -1) break
    const streamBuf = buf.subarray(dataStart, end)
    const isFlate = /\/FlateDecode\b/.test(headerSlice)
    const isImage = /\/Subtype\s*\/Image\b/.test(headerSlice)

    if (!isImage && streamBuf.length > 0) {
      let decoded: string | null = null
      if (isFlate) {
        try {
          decoded = inflateSync(streamBuf).toString('latin1')
        } catch {
          try {
            decoded = inflateRawSync(streamBuf).toString('latin1')
          } catch {
            decoded = null
          }
        }
      } else {
        decoded = streamBuf.toString('latin1')
      }

      if (decoded && (decoded.includes('Tj') || decoded.includes('TJ'))) {
        const extracted = extractTextFromContentStream(decoded)
        if (extracted.trim()) chunks.push(extracted)
      }
    }
    pos = end + 9
  }

  const cleaned = chunks
    .join('\n\n')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

  if (cleaned.length < 10) {
    throw new PdfExtractError('Could not extract selectable text from this PDF (it may be a scanned image). Paste its text or upload a .txt / .md / .csv file instead.')
  }
  return cleaned
}
