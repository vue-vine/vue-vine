import type { VineFileCtx } from '@vue-vine/compiler'
import type { VirtualCode } from '@vue/language-core'
import { getTemplateElementContentRange } from './ast-utils'
import { FULL_FEATURES, turnBackToCRLF } from './shared'

/**
 * Create style embedded codes
 */
export function* createStyleEmbeddedCodes(
  vineFileCtx: VineFileCtx,
): Generator<VirtualCode> {
  for (const styleDefines of Object.values(vineFileCtx.styleDefine)) {
    for (const {
      lang,
      source: styleSource,
      range,
      compCtx,
      isExternalFilePathSource,
    } of styleDefines) {
      if (!range) {
        return
      }

      // Skip external file paths and empty styles
      if (isExternalFilePathSource || !styleSource.trim().length) {
        continue
      }

      // Convert LF to CRLF if needed for Volar location mapping
      const source = vineFileCtx.isCRLF
        ? turnBackToCRLF(styleSource)
        : styleSource

      yield {
        id: `${compCtx.fnName}_style_${lang}`.toLowerCase(),
        languageId: lang,
        snapshot: {
          getText: (start, end) => source.slice(start, end),
          getLength: () => source.length,
          getChangeRange: () => undefined,
        },
        mappings: [{
          sourceOffsets: [range[0]],
          generatedOffsets: [0],
          lengths: [source.length],
          data: FULL_FEATURES,
        }],
        embeddedCodes: [],
      }
    }
  }
}

/**
 * Create template HTML embedded codes
 */
export function* createTemplateHTMLEmbeddedCodes(
  vineFileCtx: VineFileCtx,
): Generator<VirtualCode> {
  for (const [i, compFn] of Object.entries(vineFileCtx.vineCompFns)) {
    const { fnName, templateSource, templateStringNode } = compFn
    if (!templateStringNode) {
      continue
    }

    const source = vineFileCtx.isCRLF
      ? turnBackToCRLF(templateSource)
      : templateSource

    yield {
      id: `${i}_${fnName}_template`.toLowerCase(),
      languageId: 'html',
      snapshot: {
        getText: (start, end) => source.slice(start, end),
        getLength: () => source.length,
        getChangeRange: () => undefined,
      },
      mappings: [{
        sourceOffsets: [getTemplateElementContentRange(templateStringNode.quasi.quasis[0])[0]],
        generatedOffsets: [0],
        lengths: [source.length],
        data: FULL_FEATURES,
      }],
      embeddedCodes: [],
    }
  }
}

/**
 * Create source virtual code
 */
export function* createSourceVirtualCode(
  snapshotContent: string,
): Generator<VirtualCode> {
  yield {
    id: 'source',
    languageId: 'typescript',
    snapshot: {
      getText: (start, end) => snapshotContent.slice(start, end),
      getLength: () => snapshotContent.length,
      getChangeRange: () => undefined,
    },
    mappings: [{
      sourceOffsets: [0],
      generatedOffsets: [0],
      lengths: [snapshotContent.length],
      data: FULL_FEATURES,
    }],
    embeddedCodes: [],
  }
}
