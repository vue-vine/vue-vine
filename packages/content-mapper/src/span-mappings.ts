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
  if (data.completion || data.__propsCompletion || data.__importCompletion) {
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

    // Volar `__combineToken` multi-segment combined spans:
    // 1. Dual 0-length boundary pairs `[start, 0]` + `[end, 0]` define a diagnostic-only
    //    fill span (e.g. component props object `{ ... }` mapped to `<CompName>`).
    // 2. Prefix/multi-part identifier spans (e.g. `['', 'on'] + ['Foo', 'foo']` for `@foo`)
    //    combine into a single virtual range `[g0..gLastEnd] -> [s0..sLastEnd]`.
    const isBoundaryPair = count === 2
      && mapping.lengths[0] === 0
      && mapping.lengths[1] === 0
      && (mapping.generatedLengths?.[0] ?? 0) === 0
      && (mapping.generatedLengths?.[1] ?? 0) === 0

    if (isBoundaryPair || (mapping.data?.__combineToken && count >= 2)) {
      const last = count - 1
      const lastOrigLen = mapping.lengths[last]
      const lastVirtLen = mapping.generatedLengths?.[last] ?? lastOrigLen
      const virtualStart = mapping.generatedOffsets[0]
      const virtualEnd = mapping.generatedOffsets[last] + lastVirtLen
      const originalStart = mapping.sourceOffsets[0]
      const originalEnd = mapping.sourceOffsets[last] + lastOrigLen

      if (
        virtualStart >= 0
        && originalStart >= 0
        && virtualEnd > virtualStart
        && originalEnd >= originalStart
        && virtualEnd <= generatedText.length
        && originalEnd <= originalText.length
      ) {
        if (isBoundaryPair) {
          fills.push({
            virtualStart,
            virtualEnd,
            originalStart,
            originalEnd,
            kind: SpanMapKind.Atom,
            features: SpanMapFeature.None,
          })
        }
        else {
          const virtualLength = virtualEnd - virtualStart
          const originalLength = originalEnd - originalStart
          const isVerbatim = virtualLength > 0
            && virtualLength === originalLength
            && generatedText.slice(virtualStart, virtualEnd) === originalText.slice(originalStart, originalEnd)
          const features = languageFeatures ? sourceFeatures : SpanMapFeature.None
          const candidate: CandidateSpan = {
            virtualStart,
            virtualEnd,
            originalStart,
            originalEnd,
            kind: isVerbatim ? SpanMapKind.Verbatim : SpanMapKind.Atom,
            features,
          }
          if (!sourceFeatures && candidate.kind !== SpanMapKind.Verbatim) {
            fills.push(candidate)
          }
          else {
            candidates.push(candidate)
          }
        }
      }
      continue
    }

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

  // Prefer Verbatim over Atom, feature-bearing over diagnostic-only,
  // shorter (more specific) spans over wider spans, then earlier virtual start.
  candidates.sort((a, b) =>
    a.kind - b.kind
    || (b.features ? 1 : 0) - (a.features ? 1 : 0)
    || (a.originalEnd - a.originalStart) - (b.originalEnd - b.originalStart)
    || a.virtualStart - b.virtualStart
    || (a.virtualEnd - a.virtualStart) - (b.virtualEnd - b.virtualStart),
  )

  const selected: CandidateSpan[] = []
  const occupiedZeroStarts = new Set<number>()

  const hasVirtualOverlap = (start: number, end: number): boolean => {
    if (start === end) {
      if (occupiedZeroStarts.has(start)) {
        return true
      }
      return selected.some(s => s.virtualStart < start && start < s.virtualEnd)
    }
    return selected.some(s => intervalsOverlap(start, end, s.virtualStart, s.virtualEnd))
  }

  // TS 7.1 content mapper validator (TS100038) allows duplicate identical original spans,
  // but rejects partially overlapping non-identical original spans.
  const hasNonIdenticalOriginalOverlap = (oStart: number, oEnd: number): boolean => {
    return selected.some((s) => {
      if (oStart === s.originalStart && oEnd === s.originalEnd) {
        return false
      }
      if (oStart === oEnd) {
        return s.originalStart < oStart && oStart < s.originalEnd
      }
      if (s.originalStart === s.originalEnd) {
        return oStart < s.originalStart && s.originalStart < oEnd
      }
      return intervalsOverlap(oStart, oEnd, s.originalStart, s.originalEnd)
    })
  }

  // When a navigation Atom (e.g. synthesized `onFoo` -> original `foo`) targets a strict
  // sub-span of an existing Verbatim span, split the Verbatim span around `[oStart, oEnd]`
  // so both mappings share the exact identical original span (satisfying TS100038 while
  // enabling bidirectional Go-to-Definition and Find References).
  const trySplitEnclosingVerbatim = (oStart: number, oEnd: number): boolean => {
    if (oEnd <= oStart) {
      return false
    }
    const enclosingIndices: number[] = []
    for (let i = 0; i < selected.length; i++) {
      const s = selected[i]
      if (oStart === s.originalStart && oEnd === s.originalEnd) {
        continue
      }
      if (s.originalStart === s.originalEnd) {
        if (oStart < s.originalStart && s.originalStart < oEnd) {
          return false
        }
        continue
      }
      if (!intervalsOverlap(oStart, oEnd, s.originalStart, s.originalEnd)) {
        continue
      }
      // Can only split if `s` is a Verbatim span strictly enclosing `[oStart, oEnd]`
      if (s.kind === SpanMapKind.Verbatim && s.originalStart <= oStart && oEnd <= s.originalEnd) {
        enclosingIndices.push(i)
      }
      else {
        return false
      }
    }
    if (enclosingIndices.length === 0) {
      return false
    }
    for (let k = enclosingIndices.length - 1; k >= 0; k--) {
      const idx = enclosingIndices[k]
      const s = selected[idx]
      const pieces: CandidateSpan[] = []
      const prefixLen = oStart - s.originalStart
      const innerLen = oEnd - oStart
      const suffixLen = s.originalEnd - oEnd
      if (prefixLen > 0) {
        pieces.push({
          ...s,
          virtualEnd: s.virtualStart + prefixLen,
          originalEnd: oStart,
        })
      }
      pieces.push({
        ...s,
        virtualStart: s.virtualStart + prefixLen,
        virtualEnd: s.virtualStart + prefixLen + innerLen,
        originalStart: oStart,
        originalEnd: oEnd,
      })
      if (suffixLen > 0) {
        pieces.push({
          ...s,
          virtualStart: s.virtualStart + prefixLen + innerLen,
          originalStart: oEnd,
        })
      }
      selected.splice(idx, 1, ...pieces)
    }
    return true
  }

  for (const candidate of candidates) {
    if (hasVirtualOverlap(candidate.virtualStart, candidate.virtualEnd)) {
      continue
    }
    if (hasNonIdenticalOriginalOverlap(candidate.originalStart, candidate.originalEnd)) {
      if (
        candidate.kind !== SpanMapKind.Atom
        || !candidate.features
        || !trySplitEnclosingVerbatim(candidate.originalStart, candidate.originalEnd)
      ) {
        continue
      }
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
    if (
      fill.virtualStart === fill.virtualEnd
      || hasNonIdenticalOriginalOverlap(fill.originalStart, fill.originalEnd)
    ) {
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

  // Count duplicate original spans so we never merge a shared span into a wider one
  // (which would create a partial original overlap rejected by TS100038).
  const originalSpanCounts = new Map<string, number>()
  for (const span of selected) {
    const key = `${span.originalStart}:${span.originalEnd}`
    originalSpanCounts.set(key, (originalSpanCounts.get(key) ?? 0) + 1)
  }

  // Merge adjacent compatible Verbatim segments when neither original span is shared.
  const merged: CandidateSpan[] = []
  for (const span of selected) {
    const prev = merged[merged.length - 1]
    const prevKey = prev ? `${prev.originalStart}:${prev.originalEnd}` : ''
    const spanKey = `${span.originalStart}:${span.originalEnd}`
    if (
      prev
      && prev.kind === SpanMapKind.Verbatim
      && span.kind === SpanMapKind.Verbatim
      && prev.features === span.features
      && prev.virtualEnd === span.virtualStart
      && prev.originalEnd === span.originalStart
      && originalSpanCounts.get(prevKey) === 1
      && originalSpanCounts.get(spanKey) === 1
    ) {
      prev.virtualEnd = span.virtualEnd
      prev.originalEnd = span.originalEnd
      originalSpanCounts.set(`${prev.originalStart}:${prev.originalEnd}`, 1)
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
