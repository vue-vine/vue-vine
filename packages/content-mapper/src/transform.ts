import type { VueVineVirtualCode } from '@vue-vine/language-service'
import type { VueCompilerOptions } from '@vue/language-core'
import type { ContentMapperDiagnostic, PositionEncoding, TransformResult } from 'ts-content-mapper'
import ts from '@typescript/typescript6'
import { createVueVineVirtualCode } from '@vue-vine/language-service'
import { getDefaultCompilerOptions } from '@vue/language-core'
import { stringIndexToPosition } from 'ts-content-mapper'
import { convertVolarMappingsToSpanMappings } from './span-mappings'

type VineCompileDiagnostic = VueVineVirtualCode['vineMetaCtx']['vineCompileErrs'][number]

export interface TransformVineFileOptions {
  vueCompilerOptions?: VueCompilerOptions
  tsCompilerOptions?: ts.CompilerOptions
  positionEncoding?: PositionEncoding
  languageFeatures?: boolean
}

function lineColumnToOffset(content: string, line: number, column: number): number {
  if (line <= 1) {
    return Math.min(Math.max(0, column), content.length)
  }
  let currentLine = 1
  let offset = 0
  while (offset < content.length && currentLine < line) {
    const nl = content.indexOf('\n', offset)
    if (nl === -1) {
      return content.length
    }
    offset = nl + 1
    currentLine++
  }
  return Math.min(offset + Math.max(0, column), content.length)
}

function vineDiagnosticToContentMapperDiagnostic(
  diag: VineCompileDiagnostic,
  originalText: string,
  positionEncoding: PositionEncoding,
  index: number,
): ContentMapperDiagnostic {
  let rawStart = 0
  let rawEnd = 0

  if (diag.location) {
    const { start, end } = diag.location
    rawStart = typeof start.index === 'number'
      ? start.index
      : lineColumnToOffset(originalText, start.line, start.column)
    rawEnd = typeof end.index === 'number'
      ? end.index
      : lineColumnToOffset(originalText, end.line, end.column)
  }

  rawStart = Math.max(0, Math.min(rawStart, originalText.length))
  rawEnd = Math.max(rawStart, Math.min(rawEnd, originalText.length))

  const start = positionEncoding === 'utf-16'
    ? rawStart
    : stringIndexToPosition(originalText, rawStart, positionEncoding)
  const end = positionEncoding === 'utf-16'
    ? rawEnd
    : stringIndexToPosition(originalText, rawEnd, positionEncoding)

  return {
    messageText: diag.msg,
    start,
    length: Math.max(0, end - start),
    code: 1000 + index,
  }
}

/**
 * Transform a `.vine` (or `.vine.ts`) file into a TS 7.1 Content Mapper `TransformResult`.
 */
export function transformVineFile(
  fileName: string,
  content: string,
  options: TransformVineFileOptions = {},
): TransformResult {
  const {
    vueCompilerOptions = getDefaultCompilerOptions(),
    tsCompilerOptions = {},
    positionEncoding = 'utf-16',
    languageFeatures = true,
  } = options

  const virtualCode = createVueVineVirtualCode(
    ts as unknown as typeof import('typescript'),
    fileName,
    content,
    tsCompilerOptions as unknown as import('typescript').CompilerOptions,
    vueCompilerOptions,
    'extension',
  )

  const text = virtualCode.snapshot.getText(0, virtualCode.snapshot.getLength())
  const mappings = convertVolarMappingsToSpanMappings(
    virtualCode.mappings,
    text,
    content,
    {
      positionEncoding,
      languageFeatures,
    },
  )

  const diagnostics = virtualCode.vineMetaCtx.vineCompileErrs.map((err, idx) =>
    vineDiagnosticToContentMapperDiagnostic(err, content, positionEncoding, idx),
  )

  return {
    text,
    extension: '.ts',
    mappings,
    ...(diagnostics.length > 0 ? { diagnostics } : {}),
  }
}
