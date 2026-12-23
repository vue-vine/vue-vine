import type { VineCodeInformation } from '@vue-vine/language-service'
import type { Mapping } from '@vue/language-core'
import type { PositionEncoding, SpanMapFeatures, SpanMapping } from 'ts-content-mapper'
import { SpanMapFeature, SpanMapKind, stringIndexToPosition } from 'ts-content-mapper'

export interface ConvertSpanMappingsOptions {
  /** Position encoding negotiated with TypeScript (defaults to `'utf-16'`). */
  positionEncoding?: PositionEncoding
  /** Set `false` for CLI-only mode (emits `features = 0` while preserving diagnostic spans). */
  languageFeatures?: boolean
}

const NAVIGATION_FEATURES
  = SpanMapFeature.Definition
    | SpanMapFeature.TypeDefinition
    | SpanMapFeature.Implementation
    | SpanMapFeature.References
    | SpanMapFeature.DocumentHighlights
    | SpanMapFeature.Rename
    | SpanMapFeature.CallHierarchy
    | SpanMapFeature.LinkedEditing

const COMPLETION_FEATURES
  = SpanMapFeature.Completion
    | SpanMapFeature.AutoInsert

const SEMANTIC_FEATURES
  = SpanMapFeature.Hover
    | SpanMapFeature.SignatureHelp
    | SpanMapFeature.InlayHints
    | SpanMapFeature.SemanticTokens
    | SpanMapFeature.DocumentSymbols
    | SpanMapFeature.CodeLens

const STRUCTURE_FEATURES
  = SpanMapFeature.FoldingRanges
    | SpanMapFeature.SelectionRanges

/**
 * Translate Volar `CodeInformation` flags to a TS 7.1 `SpanMapFeature` bitmask.
 */
export function codeInformationToSpanFeatures(
  data: VineCodeInformation | undefined,
): SpanMapFeatures {
  if (!data) {
    return SpanMapFeature.None
  }

  let features = SpanMapFeature.None

  if (data.semantic) {
    features |= SEMANTIC_FEATURES
  }
  if (data.completion) {
    features |= COMPLETION_FEATURES
  }
  if (data.navigation) {
    features |= NAVIGATION_FEATURES | SpanMapFeature.CodeActions
  }
  if (data.verification) {
    features |= SpanMapFeature.CodeActions
  }
  if (data.format) {
    features |= SpanMapFeature.Formatting
  }
  if (data.structure) {
    features |= STRUCTURE_FEATURES
  }

  return features
}

interface CandidateSpan {
  virtualStart: number
  virtualEnd: number
  originalStart: number
  originalEnd: number
  kind: SpanMapKind
  features: SpanMapFeatures
}

function intervalsOverlap(startA: number, endA: number, startB: number, endB: number): boolean {
  return startA < endB && startB < endA
}

function toEncodedOffset(text: string, index: number, encoding: PositionEncoding): number {
  if (encoding === 'utf-16') {
    return index
  }
  return stringIndexToPosition(text, index, encoding)
}

/**
 * Convert Volar `Mapping<VineCodeInformation>[]` into sorted, non-overlapping
 * TS 7.1 Content Mapper `SpanMapping[]` tuples.
 */
export function convertVolarMappingsToSpanMappings(
  mappings: readonly Mapping<VineCodeInformation>[],
  generatedText: string,
  originalText: string,
  options: ConvertSpanMappingsOptions = {},
): SpanMapping[] {
  const {
    positionEncoding = 'utf-16',
    languageFeatures = true,
  } = options

  const candidates: CandidateSpan[] = []
  const fills: CandidateSpan[] = []

  for (const mapping of mappings) {
    const sourceFeatures = codeInformationToSpanFeatures(mapping.data)
    const count = Math.min(
      mapping.sourceOffsets.length,
      mapping.generatedOffsets.length,
      mapping.lengths.length,
    )

    for (let i = 0; i < count; i++) {
      const originalStart = mapping.sourceOffsets[i]
      const virtualStart = mapping.generatedOffsets[i]
      const originalLength = mapping.lengths[i]
      const virtualLength = mapping.generatedLengths?.[i] ?? originalLength

      const originalEnd = originalStart + originalLength
      const virtualEnd = virtualStart + virtualLength

      if (
        virtualStart < 0
        || originalStart < 0
        || virtualLength < 0
        || originalLength < 0
        || virtualEnd > generatedText.length
        || originalEnd > originalText.length
      ) {
        continue
      }

      // Skip completely empty spans (0-length in both virtual and original)
      // unless they carry navigation or completion anchor features.
      let features = languageFeatures ? sourceFeatures : SpanMapFeature.None
      if (virtualLength === 0) {
        features &= NAVIGATION_FEATURES | COMPLETION_FEATURES
        if (!features) {
          continue
        }
      }

      const isVerbatim = virtualLength > 0
        && virtualLength === originalLength
        && generatedText.slice(virtualStart, virtualEnd) === originalText.slice(originalStart, originalEnd)

      const candidate: CandidateSpan = {
        virtualStart,
        virtualEnd,
        originalStart,
        originalEnd,
        kind: isVerbatim ? SpanMapKind.Verbatim : SpanMapKind.Atom,
        features,
      }

      // Feature-less non-verbatim spans only carry diagnostics; let richer inner spans win.
      if (!sourceFeatures && candidate.kind !== SpanMapKind.Verbatim) {
        fills.push(candidate)
      }
      else {
        candidates.push(candidate)
      }
    }
  }

  // Prefer Verbatim over Atom, earlier start, and shorter (more specific) spans.
  candidates.sort((a, b) =>
    a.kind - b.kind
    || a.virtualStart - b.virtualStart
    || (a.virtualEnd - a.virtualStart) - (b.virtualEnd - b.virtualStart),
  )

  const selected: CandidateSpan[] = []
  const occupiedZeroStarts = new Set<number>()

  const hasOverlap = (start: number, end: number): boolean => {
    if (start === end) {
      if (occupiedZeroStarts.has(start)) {
        return true
      }
      return selected.some(s => s.virtualStart < start && start < s.virtualEnd)
    }
    return selected.some(s => intervalsOverlap(start, end, s.virtualStart, s.virtualEnd))
  }

  for (const candidate of candidates) {
    if (hasOverlap(candidate.virtualStart, candidate.virtualEnd)) {
      continue
    }
    selected.push(candidate)
    if (candidate.virtualStart === candidate.virtualEnd) {
      occupiedZeroStarts.add(candidate.virtualStart)
    }
  }

  // Fill uncovered portions of diagnostic-only spans so type errors still map back.
  fills.sort((a, b) =>
    (a.virtualEnd - a.virtualStart) - (b.virtualEnd - b.virtualStart)
    || a.virtualStart - b.virtualStart,
  )

  for (const fill of fills) {
    if (fill.virtualStart === fill.virtualEnd) {
      continue
    }
    const overlapping = selected
      .filter(s => intervalsOverlap(fill.virtualStart, fill.virtualEnd, s.virtualStart, s.virtualEnd))
      .sort((a, b) => a.virtualStart - b.virtualStart)

    let cursor = fill.virtualStart
    for (const seg of overlapping) {
      if (cursor < seg.virtualStart && !occupiedZeroStarts.has(cursor)) {
        selected.push({
          ...fill,
          virtualStart: cursor,
          virtualEnd: seg.virtualStart,
        })
      }
      cursor = Math.max(cursor, seg.virtualEnd)
    }
    if (cursor < fill.virtualEnd && !occupiedZeroStarts.has(cursor)) {
      selected.push({
        ...fill,
        virtualStart: cursor,
        virtualEnd: fill.virtualEnd,
      })
    }
  }

  selected.sort((a, b) =>
    a.virtualStart - b.virtualStart
    || a.virtualEnd - b.virtualEnd,
  )

  // Merge adjacent compatible Verbatim segments to keep the wire payload compact.
  const merged: CandidateSpan[] = []
  for (const span of selected) {
    const prev = merged[merged.length - 1]
    if (
      prev
      && prev.kind === SpanMapKind.Verbatim
      && span.kind === SpanMapKind.Verbatim
      && prev.features === span.features
      && prev.virtualEnd === span.virtualStart
      && prev.originalEnd === span.originalStart
    ) {
      prev.virtualEnd = span.virtualEnd
      prev.originalEnd = span.originalEnd
    }
    else {
      merged.push({ ...span })
    }
  }

  return merged.map((span): SpanMapping => {
    const vStart = toEncodedOffset(generatedText, span.virtualStart, positionEncoding)
    const vEnd = toEncodedOffset(generatedText, span.virtualEnd, positionEncoding)
    const oStart = toEncodedOffset(originalText, span.originalStart, positionEncoding)
    const oEnd = toEncodedOffset(originalText, span.originalEnd, positionEncoding)

    return [
      vStart,
      vEnd - vStart,
      oStart,
      oEnd - oStart,
      span.kind,
      span.features,
    ]
  })
}
