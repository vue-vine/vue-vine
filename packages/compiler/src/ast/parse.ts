import type { ParseResult, ParserOptions } from 'oxc-parser'
import type { SourceLocation, SourcePosition } from './types'
import { parseSync } from 'oxc-parser'

const DEFAULT_FILENAME = 'file.vine.ts'

/**
 * Blank out lines covered by a span using spaces while preserving `\r` and `\n`
 * so all character offsets in the rest of the file stay unchanged.
 */
function blankLineRange(chars: string[], startOffset: number, endOffset: number): void {
  let lineStart = Math.max(0, Math.min(startOffset, chars.length))
  while (lineStart > 0 && chars[lineStart - 1] !== '\n') {
    lineStart--
  }
  let lineEnd = Math.max(lineStart, Math.min(endOffset, chars.length))
  while (lineEnd < chars.length && chars[lineEnd] !== '\n' && chars[lineEnd] !== '\r') {
    lineEnd++
  }
  for (let i = lineStart; i < lineEnd; i++) {
    if (chars[i] !== '\r' && chars[i] !== '\n') {
      chars[i] = ' '
    }
  }
}

/**
 * Find the start offset of the previous non-empty line before `offset`,
 * useful when a syntax error (like a trailing `.`) is reported at the first token of the next line.
 */
function findPreviousNonEmptyLineOffset(code: string, offset: number): number | null {
  let pos = Math.max(0, Math.min(offset, code.length))
  // Move to start of current line
  while (pos > 0 && code[pos - 1] !== '\n') {
    pos--
  }
  // Skip the preceding newline
  if (pos === 0) {
    return null
  }
  pos--
  if (pos > 0 && code[pos - 1] === '\r') {
    pos--
  }
  // Scan backwards over blank lines
  while (pos > 0 && (code[pos - 1] === ' ' || code[pos - 1] === '\t' || code[pos - 1] === '\r' || code[pos - 1] === '\n')) {
    pos--
  }
  return pos > 0 ? pos - 1 : null
}

/**
 * Lightweight recovery for IDE incomplete code (e.g. `const x = vineProp.\n return vine\`...\``):
 * oxc-parser may return an empty `program.body` on hard syntax errors.
 * Blanking the offending line (or the preceding incomplete line) with spaces preserves
 * exact offsets for all surviving statements and template literals.
 */
function tryRecoverIncompleteParse(
  filename: string,
  code: string,
  options: ParserOptions,
  initialResult: ParseResult,
): ParseResult {
  const firstLabel = initialResult.errors[0]?.labels?.[0]
  if (!firstLabel) {
    return initialResult
  }

  // Attempt 1: blank the line immediately preceding the reported error (handles trailing `.`, `(`, `=`)
  const prevLinePos = findPreviousNonEmptyLineOffset(code, firstLabel.start)
  if (prevLinePos !== null) {
    const chars = code.split('')
    blankLineRange(chars, prevLinePos, prevLinePos)
    const recovered = parseSync(filename, chars.join(''), options)
    if (recovered.program.body.length > 0) {
      return recovered
    }
  }

  // Attempt 2: blank the error line itself
  const chars = code.split('')
  for (const err of initialResult.errors) {
    const label = err.labels?.[0]
    if (label) {
      blankLineRange(chars, label.start, label.end)
    }
  }
  const recovered = parseSync(filename, chars.join(''), options)
  return recovered.program.body.length > 0 ? recovered : initialResult
}

export function parseVineSource(
  code: string,
  options: ParserOptions = {},
  filename: string = DEFAULT_FILENAME,
): ParseResult {
  const finalOptions: ParserOptions = {
    lang: 'ts',
    sourceType: 'module',
    ...options,
  }
  try {
    const result = parseSync(filename, code, finalOptions)
    if (result.errors.length > 0 && result.program.body.length === 0 && code.trim().length > 0) {
      return tryRecoverIncompleteParse(filename, code, finalOptions, result)
    }
    return result
  }
  catch {
    return parseSync(filename, '', finalOptions)
  }
}

const lineStartsCache = new WeakMap<object, number[]>()

export function computeLineStarts(code: string): number[] {
  const starts: number[] = [0]
  for (let i = 0; i < code.length; i++) {
    if (code.charCodeAt(i) === 10) { // '\n'
      starts.push(i + 1)
    }
  }
  return starts
}

function getCachedLineStarts(cacheKey: object, code: string): number[] {
  let starts = lineStartsCache.get(cacheKey)
  if (!starts) {
    starts = computeLineStarts(code)
    lineStartsCache.set(cacheKey, starts)
  }
  return starts
}

export function offsetToPosition(lineStarts: number[], offset: number): SourcePosition {
  let low = 0
  let high = lineStarts.length - 1
  while (low < high) {
    const mid = (low + high + 1) >> 1
    if (lineStarts[mid] <= offset) {
      low = mid
    }
    else {
      high = mid - 1
    }
  }
  return {
    line: low + 1,
    column: offset - lineStarts[low],
    index: offset,
  }
}

export function getNodeLocation(
  fileCtx: { originCode: string, fileId?: string },
  node: { start?: number | null, end?: number | null } | null | undefined,
): SourceLocation | undefined {
  if (!node || node.start == null || node.end == null) {
    return undefined
  }
  const lineStarts = getCachedLineStarts(fileCtx, fileCtx.originCode)
  return {
    start: offsetToPosition(lineStarts, node.start),
    end: offsetToPosition(lineStarts, node.end),
    filename: fileCtx.fileId,
  }
}
