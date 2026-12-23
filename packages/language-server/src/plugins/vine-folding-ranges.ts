import type { FoldingRange, LanguageServicePlugin, Mapper } from '@volar/language-service'
import type { VineFnCompCtx } from '@vue-vine/compiler'
import type { TextDocument } from 'vscode-languageserver-textdocument'
import { _breakableTraverse } from '@vue-vine/compiler'
import { isVueVineVirtualCode } from '@vue-vine/language-service'
import { URI } from 'vscode-uri'

function transformOffsetsToRange(
  startOffset: number | null | undefined,
  endOffset: number | null | undefined,
  document: TextDocument,
  mapper: Mapper,
) {
  let start = 0
  let end = 0

  // `toGeneratedLocation` is a generator so we need to iterate it to get the first value
  ;[start] = mapper.toGeneratedLocation(startOffset ?? 0).next().value ?? []
  ;[end] = mapper.toGeneratedLocation(endOffset ?? 0).next().value ?? []

  return {
    start: document.positionAt(start ?? 0),
    end: document.positionAt(end ?? 0),
  }
}

function addAllRangesForFnDecl(
  fnDeclNode: VineFnCompCtx['fnDeclNode'],
  document: TextDocument,
  mapper: Mapper,
  foldingRanges: FoldingRange[],
) {
  _breakableTraverse(
    fnDeclNode,
    (node) => {
      if (node.start == null || node.end == null) {
        return
      }
      const { start, end } = transformOffsetsToRange(node.start, node.end, document, mapper)
      // If this node's location is across multiple lines, add the range
      if (start && end && start.line !== end.line) {
        foldingRanges.push({
          startLine: start.line,
          startCharacter: start.character,
          endLine: end.line,
          endCharacter: end.character,
          kind: 'region',
        })
      }
    },
  )
}

export function createVineFoldingRangesPlugin(
  tsSyntacticService?: LanguageServicePlugin,
): LanguageServicePlugin {
  return {
    name: 'vue-vine-folding-ranges',
    capabilities: {
      foldingRangeProvider: true,
    },
    create(context) {
      return {
        provideFoldingRanges(document, token) {
          if (document.languageId !== 'typescript' && document.languageId !== 'ts' && document.languageId !== 'vine') {
            return
          }

          // Get typescript original analyzed folding ranges
          const providedFoldingRanges = tsSyntacticService?.create(context)?.provideFoldingRanges?.(document, token)

          const foldingRanges = (providedFoldingRanges ?? []) as FoldingRange[]

          const docUri = URI.parse(document.uri)
          const decoded = context.decodeEmbeddedDocumentUri(docUri)
          if (!decoded) {
            // Not a embedded document
            return foldingRanges
          }
          const [sourceScriptId, embeddedCodeId] = decoded
          const sourceScript = context.language.scripts.get(sourceScriptId)
          const virtualCode = sourceScript?.generated?.embeddedCodes?.get(embeddedCodeId)
          if (!sourceScript || !virtualCode || !isVueVineVirtualCode(virtualCode)) {
            return
          }

          const mapper = context.language.maps.get(
            virtualCode,
            sourceScript,
          )

          virtualCode.vineMetaCtx.vineFileCtx.vineCompFns.forEach((compFn) => {
            addVineCompFnFoldingRange(compFn)
          })

          return foldingRanges

          function addVineCompFnFoldingRange(compFn: VineFnCompCtx) {
            const fnDeclNode = compFn.fnDeclNode
            const { start, end } = transformOffsetsToRange(fnDeclNode.start, fnDeclNode.end, document, mapper)

            if (start && end) {
              foldingRanges.push({
                startLine: start.line,
                startCharacter: start.character,
                endLine: end.line,
                endCharacter: end.character,
                kind: 'region',
              })
            }

            addAllRangesForFnDecl(fnDeclNode, document, mapper, foldingRanges)
          }
        },
      }
    },
  }
}
