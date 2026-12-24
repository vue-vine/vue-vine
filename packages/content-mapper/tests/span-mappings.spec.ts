import type { VineCodeInformation } from '@vue-vine/language-service'
import type { Mapping } from '@vue/language-core'
import { SpanMapFeature, SpanMapKind } from 'ts-content-mapper'
import { describe, expect, it } from 'vitest'
import { codeInformationToSpanFeatures, convertVolarMappingsToSpanMappings } from '../src'

describe('codeInformationToSpanFeatures', () => {
  it('returns None for undefined or empty data', () => {
    expect(codeInformationToSpanFeatures(undefined)).toBe(SpanMapFeature.None)
    expect(codeInformationToSpanFeatures({})).toBe(SpanMapFeature.None)
  })

  it('maps Volar CodeInformation flags to TS 7.1 SpanMapFeature bitmask', () => {
    const full = codeInformationToSpanFeatures({
      semantic: true,
      completion: true,
      navigation: true,
      verification: true,
      format: true,
      structure: true,
    })

    expect(full & SpanMapFeature.Hover).toBeTruthy()
    expect(full & SpanMapFeature.Completion).toBeTruthy()
    expect(full & SpanMapFeature.Definition).toBeTruthy()
    expect(full & SpanMapFeature.References).toBeTruthy()
    expect(full & SpanMapFeature.Rename).toBeTruthy()
    expect(full & SpanMapFeature.CodeActions).toBeTruthy()
    expect(full & SpanMapFeature.Formatting).toBeTruthy()
    expect(full & SpanMapFeature.FoldingRanges).toBeTruthy()
  })
})

describe('convertVolarMappingsToSpanMappings', () => {
  it('classifies identical spans as Verbatim and merges adjacent compatible segments', () => {
    const original = 'const count = 1'
    const generated = '/*pre*/const count = 1'
    const data: VineCodeInformation = { semantic: true, navigation: true }

    const mappings: Mapping<VineCodeInformation>[] = [
      {
        sourceOffsets: [0],
        generatedOffsets: [7],
        lengths: [6],
        data,
      },
      {
        sourceOffsets: [6],
        generatedOffsets: [13],
        lengths: [9],
        data,
      },
    ]

    const result = convertVolarMappingsToSpanMappings(mappings, generated, original)
    expect(result).toHaveLength(1)
    expect(result[0]).toEqual([
      7,
      15,
      0,
      15,
      SpanMapKind.Verbatim,
      codeInformationToSpanFeatures(data),
    ])
  })

  it('classifies mismatched text as Atom and enforces sorted non-overlapping virtual spans', () => {
    const original = 'fooBar'
    const generated = 'prefix_foo_bar_suffix'
    const mappings: Mapping<VineCodeInformation>[] = [
      // Outer broader atom overlapping an inner verbatim span
      {
        sourceOffsets: [0],
        generatedOffsets: [7],
        lengths: [6],
        generatedLengths: [7],
        data: { verification: true },
      },
      // Inner verbatim span for "foo"
      {
        sourceOffsets: [0],
        generatedOffsets: [7],
        lengths: [3],
        data: { semantic: true, navigation: true },
      },
    ]

    const result = convertVolarMappingsToSpanMappings(mappings, generated, original)
    // Verbatim should win over Atom at offset 7..10
    expect(result).toHaveLength(1)
    expect(result[0][0]).toBe(7)
    expect(result[0][1]).toBe(3)
    expect(result[0][4]).toBe(SpanMapKind.Verbatim)
  })

  it('supports CLI-only mode (languageFeatures: false) with features = 0', () => {
    const text = 'const x = 42'
    const mappings: Mapping<VineCodeInformation>[] = [
      {
        sourceOffsets: [0],
        generatedOffsets: [0],
        lengths: [text.length],
        data: { semantic: true, navigation: true, completion: true },
      },
    ]

    const result = convertVolarMappingsToSpanMappings(mappings, text, text, {
      languageFeatures: false,
    })
    expect(result).toHaveLength(1)
    expect(result[0][5]).toBe(SpanMapFeature.None)
  })

  it('converts offsets accurately for utf-8 position encoding with multi-byte characters', () => {
    // '🌿' is 2 UTF-16 code units, 4 UTF-8 bytes
    const original = '// 🌿\nconst msg = 1'
    const generated = '/* 🌿 */\nconst msg = 1'
    const origIdx = original.indexOf('const msg')
    const genIdx = generated.indexOf('const msg')

    const mappings: Mapping<VineCodeInformation>[] = [
      {
        sourceOffsets: [origIdx],
        generatedOffsets: [genIdx],
        lengths: ['const msg'.length],
        data: { semantic: true },
      },
    ]

    const utf16 = convertVolarMappingsToSpanMappings(mappings, generated, original, {
      positionEncoding: 'utf-16',
    })
    const utf8 = convertVolarMappingsToSpanMappings(mappings, generated, original, {
      positionEncoding: 'utf-8',
    })

    // In UTF-16: '/* 🌿 */\n' is 9 code units; in UTF-8 it is 11 bytes (+2)
    expect(utf16[0][0]).toBe(genIdx)
    expect(utf8[0][0]).toBe(genIdx + 2)
    expect(utf16[0][2]).toBe(origIdx)
    expect(utf8[0][2]).toBe(origIdx + 2)
  })

  it('splits diagnostic-only fill spans around richer inner spans', () => {
    const original = 'hello world'
    const generated = 'hello world'
    const mappings: Mapping<VineCodeInformation>[] = [
      // Feature-less diagnostic fill covering whole string (Atom because text differs in length/slice)
      {
        sourceOffsets: [0],
        generatedOffsets: [0],
        lengths: [5],
        generatedLengths: [11],
        data: {},
      },
      // Inner verbatim span for "world" (6..11)
      {
        sourceOffsets: [6],
        generatedOffsets: [6],
        lengths: [5],
        data: { semantic: true },
      },
    ]

    const result = convertVolarMappingsToSpanMappings(mappings, generated, original)
    expect(result).toHaveLength(2)
    // First piece: 0..6 (filled before inner)
    expect(result[0][0]).toBe(0)
    expect(result[0][1]).toBe(6)
    // Second piece: 6..11 (verbatim inner)
    expect(result[1][0]).toBe(6)
    expect(result[1][1]).toBe(5)
    expect(result[1][4]).toBe(SpanMapKind.Verbatim)
  })

  it('prevents partial original overlaps when an original span is referenced multiple times', () => {
    const original = 'label '
    const generated = '(__VLS_ctx.label );[label];'
    const firstVirt = generated.indexOf('label ')
    const secondVirt = generated.lastIndexOf('label')

    const mappings: Mapping<VineCodeInformation>[] = [
      {
        sourceOffsets: [0],
        generatedOffsets: [firstVirt],
        lengths: [5],
        data: { semantic: true },
      },
      {
        sourceOffsets: [5],
        generatedOffsets: [firstVirt + 5],
        lengths: [1],
        data: { semantic: true },
      },
      {
        sourceOffsets: [0],
        generatedOffsets: [secondVirt],
        lengths: [5],
        data: {},
      },
    ]

    const result = convertVolarMappingsToSpanMappings(mappings, generated, original)
    // Shared "label" (0..5) must NOT merge with trailing " " (5..6)
    expect(result.some(m => m[2] === 0 && m[3] === 6)).toBe(false)
    expect(result.filter(m => m[2] === 0 && m[3] === 5)).toHaveLength(2)
  })

  it('converts Volar __combineToken 0-length boundary pairs into diagnostic Atom spans', () => {
    const original = '<CounterBadge />'
    const generated = 'const __VLS_0 = CounterBadge;\n__VLS_1({\n});'
    const propsStart = generated.indexOf('{\n}')
    const propsEnd = propsStart + 3

    const mappings: Mapping<VineCodeInformation>[] = [
      {
        sourceOffsets: [1],
        generatedOffsets: [generated.indexOf('CounterBadge')],
        lengths: [12],
        data: { semantic: true, navigation: true },
      },
      {
        sourceOffsets: [1, 13],
        generatedOffsets: [propsStart, propsEnd],
        lengths: [0, 0],
        data: { verification: true },
      },
    ]

    const result = convertVolarMappingsToSpanMappings(mappings, generated, original)
    const propsMapping = result.find(m => m[0] === propsStart && m[1] === 3)
    expect(propsMapping).toEqual([propsStart, 3, 1, 12, SpanMapKind.Atom, SpanMapFeature.None])
  })

  it('combines Volar __combineToken prefix-mapped event handlers into a single Atom span', () => {
    const original = '<Child @foo="onEvent" />'
    const generated = 'const __VLS_6 = { onFoo: (onEvent) };'
    const onFooStart = generated.indexOf('onFoo')
    const fooOrigStart = original.indexOf('foo')

    const mappings: Mapping<VineCodeInformation>[] = [
      {
        sourceOffsets: [fooOrigStart, fooOrigStart],
        generatedOffsets: [onFooStart, onFooStart + 2],
        lengths: [0, 3],
        data: {
          semantic: true,
          navigation: true,
          __combineToken: Symbol('onFoo'),
        },
      },
    ]

    const result = convertVolarMappingsToSpanMappings(mappings, generated, original)
    expect(result).toHaveLength(1)
    expect(result[0][0]).toBe(onFooStart)
    expect(result[0][1]).toBe(5) // covers full `onFoo`
    expect(result[0][2]).toBe(fooOrigStart)
    expect(result[0][3]).toBe(3) // maps to `foo`
    expect(result[0][4]).toBe(SpanMapKind.Atom)
    expect((result[0][5] ?? 0) & SpanMapFeature.References).not.toBe(0)
  })
})
