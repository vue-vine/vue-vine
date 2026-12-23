import type {
  ArrowFunctionExpression,
  FunctionExpression,
  Identifier,
  Node,
  TaggedTemplateExpression,
} from '@babel/types'
import type { VineCompFnAstCollection } from '../ast-collect'
import type {
  BabelFunctionNodeTypes,
  VineCompFnCtx,
  VineCompilerHooks,
  VineFileCtx,
  VineFnPickedInfo,
} from '../types'
import type { InternalAnalyzeCtx, InternalAnalyzeRunner, TopLevelBindingEntry } from './types'
import {
  isBlockStatement,
  isExportDefaultDeclaration,
} from '@babel/types'
import { walkIdentifiers } from '@vue/compiler-dom'
import hashId from 'hash-sum'
import { getOrCollectFileAst } from '../ast-collect'
import {
  getFunctionPickedInfos,
  isVineVaporTaggedTemplateString,
} from '../babel-helpers/ast'
import { VineBindingTypes } from '../constants'
import { vineWarn } from '../diagnostics'
import { VinePropsDefinitionBy } from '../types'
import { createLinkedCodeTag } from '../utils'
import {
  analyzeFileImportStmts,
  analyzeVineBindings,
  computeTopLevelBindings,
} from './bindings'
import {
  analyzeUseTemplateRef,
  analyzeVineCustomElement,
  analyzeVineEmits,
  analyzeVineExpose,
  analyzeVineModel,
  analyzeVineOptions,
  analyzeVineSlots,
} from './macros'
import {
  analyzeVineProps,
  analyzeVineValidators,
} from './props'
import { analyzeVineStyle } from './style'

const analyzeRunners: InternalAnalyzeRunner[] = [
  analyzeVineProps,
  analyzeVineValidators,
  analyzeVineEmits,
  analyzeVineExpose,
  analyzeVineSlots,
  analyzeVineModel,
  analyzeVineOptions,
  analyzeVineBindings,
  analyzeVineStyle,
  analyzeVineCustomElement,
  analyzeUseTemplateRef,
]

function analyzeDifferentKindVineFunctionDecls(analyzeCtx: InternalAnalyzeCtx) {
  const { vineCompFnCtx } = analyzeCtx
  const { fnItselfNode } = vineCompFnCtx
  if (!fnItselfNode) {
    return
  }
  analyzeRunners.forEach(exec => exec(analyzeCtx, fnItselfNode))
}

/**
 * Check if the function is a Vapor Vine component function.
 */
function isVaporVineCompFn(
  fnItselfNode: BabelFunctionNodeTypes | undefined,
  templateStringNode: TaggedTemplateExpression | undefined,
): boolean {
  // Check for `'use vapor'` directive in function body
  if (fnItselfNode && isBlockStatement(fnItselfNode.body)) {
    const hasUseVaporDirective = fnItselfNode.body.directives?.some(
      directive => directive.value.value === 'use vapor',
    )
    if (hasUseVaporDirective) {
      return true
    }
  }

  // Check for `return vine.vapor\`...\``
  if (templateStringNode && isVineVaporTaggedTemplateString(templateStringNode)) {
    return true
  }

  return false
}

function buildVineCompFnCtx(
  vineCompilerHooks: VineCompilerHooks,
  vineFileCtx: VineFileCtx,
  vineFnInfo: VineFnPickedInfo,
  compFnCollection: VineCompFnAstCollection | undefined,
  topLevelBindings: TopLevelBindingEntry[],
) {
  // For a normal function declaration `function xxx(...) {...}`, `fnItselfNode` is the declaration itself.
  // For a variable function declaration (`const xxx = function(...)` / `const xxx = (...) =>`),
  // `fnItselfNode` is the function expression.
  const { fnDeclNode, fnName, fnItselfNode } = vineFnInfo
  const templateReturn = compFnCollection?.templateReturn
  const templateStringNode = compFnCollection?.templateStringNode
  const scopeId = hashId(`${vineFileCtx.fileId}:${fnName}`)
  const templateStringQuasiNode = templateStringNode?.quasi.quasis[0]
  const templateSource = templateStringQuasiNode?.value.raw ?? ''
  const vineCompFnCtx: VineCompFnCtx = {
    fileCtx: vineFileCtx,
    isExportDefault: isExportDefaultDeclaration(fnDeclNode),
    isAsync: fnItselfNode?.async ?? false,
    isCustomElement: false,
    isVapor: isVaporVineCompFn(fnItselfNode, templateStringNode),
    fnName,
    scopeId,
    fnDeclNode,
    fnItselfNode,
    templateStringNode,
    templateReturn,
    templateSource,
    templateComponentNames: new Set<string>(),
    templateRefNames: new Set<string>(),
    macrosInfoForVolar: [],
    propsDestructuredNames: {},
    propsDefinitionBy: VinePropsDefinitionBy.typeLiteral,
    propsAlias: 'props',
    emitsAlias: 'emits',
    props: {},
    emits: [],
    slots: {},
    slotsAlias: 'slots',
    slotsNamesInTemplate: ['default'], // Vue component's default slot name
    vineModels: {},
    bindings: {},
    cssBindings: {},
    externalStyleFilePaths: [],
    hoistSetupStmts: [],

    getPropsTypeRecordStr({
      joinStr = ', ',
      isNeedLinkedCodeTag = false,
      isNeedJsDoc = false,
    } = {}): string {
      const fields = Object
        .entries(this.props)
        .map(
          ([propName, propMeta]) => {
            const leadingJsDoc = isNeedJsDoc
              ? `${propMeta.jsDocComments?.map(comment => `/*${comment.value}*/`).join('\n')}\n`
              : ''
            const propNameKey = (
              isNeedLinkedCodeTag
                ? `${createLinkedCodeTag('left', propName.length)}${propName}`
                : propName
            ) + (propMeta.isRequired ? '' : '?')

            return `${leadingJsDoc}${propNameKey}: ${propMeta.typeAnnotationRaw ?? 'any'}`
          },
        )
        .filter(Boolean)
        .join(joinStr)

      return `{${
        fields.length > 0
          ? `\n${fields}\n`
          : ''
      }}`
    },
  }
  const analyzeCtx: InternalAnalyzeCtx = {
    vineCompilerHooks,
    vineFileCtx,
    vineCompFnCtx,
    compFnCollection,
    topLevelBindings,
  }

  analyzeDifferentKindVineFunctionDecls(analyzeCtx)

  return vineCompFnCtx
}

function checkHoistedIdentifierReferences(
  vineCompilerHooks: VineCompilerHooks,
  vineFileCtx: VineFileCtx,
) {
  const makeErrorOnRefHoistedIdentifiers = (vineFnComp: VineCompFnCtx, identifiers: Identifier[]) => {
    for (const id of identifiers) {
      const binding = vineFnComp.bindings[id.name]
      if (binding && binding !== VineBindingTypes.LITERAL_CONST) {
        vineCompilerHooks.onError(
          vineWarn({ vineFileCtx }, {
            msg: `Cannot reference "${id.name}" locally declared variables because it will be hoisted outside of component's setup() function.`,
            location: id.loc,
          }),
        )
      }
    }
  }

  for (const vineFnComp of vineFileCtx.vineCompFns) {
    // Check `vineProp`'s validator functions
    const allValidatorFnBodys = Object.entries(vineFnComp.props)
      .filter(([_, propMeta]) => Boolean(propMeta.validator))
      .map(([_, propMeta]) => (
        propMeta.validator as (FunctionExpression | ArrowFunctionExpression | undefined)
      )?.body)

    for (const validatorFnBody of allValidatorFnBodys) {
      if (!validatorFnBody) {
        continue
      }
      const identifiers: Identifier[] = []
      walkIdentifiers(validatorFnBody, id => identifiers.push(id))
      makeErrorOnRefHoistedIdentifiers(vineFnComp, identifiers)
    }

    // Check `vineOptions`'s argument object
    const vineOptionsArg = vineFnComp.options
    if (vineOptionsArg) {
      const identifiers: Identifier[] = []
      walkIdentifiers(vineOptionsArg, id => identifiers.push(id))
      makeErrorOnRefHoistedIdentifiers(vineFnComp, identifiers)
    }

    // Check `vineModel`'s options argument
    if (vineFnComp.vineModels) {
      for (const { modelOptions } of Object.values(vineFnComp.vineModels)) {
        if (!modelOptions) {
          continue
        }
        const identifiers: Identifier[] = []
        walkIdentifiers(modelOptions, id => identifiers.push(id))
        makeErrorOnRefHoistedIdentifiers(vineFnComp, identifiers)
      }
    }
  }
}

export function analyzeVine(
  vineCompilerHooks: VineCompilerHooks,
  vineFileCtx: VineFileCtx,
  vineCompFnDecls: Node[],
): void {
  const fileAstCollection = getOrCollectFileAst(vineFileCtx, vineCompFnDecls)

  // Analyze all import statements in this file and record Vue import aliases
  // (e.g. 'ref', 'reactive') for binding analysis.
  analyzeFileImportStmts(vineFileCtx)

  // Precompute top-level bindings once per file
  const topLevelBindings = computeTopLevelBindings(vineFileCtx, fileAstCollection)

  // Analyze all Vine component functions in this file
  vineCompFnDecls.forEach(
    (vineFnCompDecl) => {
      const pickedInfos = fileAstCollection.fnDeclInfos.get(vineFnCompDecl)
        ?? getFunctionPickedInfos(vineFnCompDecl)
      pickedInfos.forEach((vineFnInfo) => {
        const compFnCollection = vineFnInfo.fnItselfNode
          ? fileAstCollection.compFnCollections.get(vineFnInfo.fnItselfNode)
          : undefined
        vineFileCtx.vineCompFns.push(
          buildVineCompFnCtx(
            vineCompilerHooks,
            vineFileCtx,
            vineFnInfo,
            compFnCollection,
            topLevelBindings,
          ),
        )
      })
    },
  )

  checkHoistedIdentifierReferences(vineCompilerHooks, vineFileCtx)

  // Populate customElements.define() calls collected during the single AST pass
  for (const { tagName, componentFnName } of fileAstCollection.customElementRegistrations) {
    vineFileCtx.customElementRegistrations.set(tagName, componentFnName)
  }
}
