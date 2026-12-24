import type { BaseCodegenResult, CompilerOptions, RootNode } from '@vue/compiler-core'
import type { AttributeNode, NodeTransform, CodegenResult as VDOMCodegenResult, SourceLocation as VueSourceLocation } from '@vue/compiler-dom'
import type { VaporCodegenResult } from '@vue/compiler-vapor'
import type { SourceLocation } from '../ast'
import type { VineCompFnCtx, VineCompilerHooks, VineCompilerOptions, VineFileCtx } from '../types'
import type { ImportItem } from './transform-asset-url'
import { compile as compileVDOM, ElementTypes, NodeTypes, parse as vdomParse } from '@vue/compiler-dom'
import { compile as compileSSR } from '@vue/compiler-ssr'
import { compile as compileVapor, parse as vaporParse } from '@vue/compiler-vapor'
import { NOOP } from '@vue/shared'
import lineColumn from 'line-column'
import { getTemplateElementContentRange } from '../ast'
import { vineErr, vineWarn } from '../diagnostics'
import { transformAssetUrl } from './transform-asset-url'
import { transformBooleanProp } from './transform-negative-bool'
import { transformSrcset } from './transform-srcset'
import { walkVueTemplateAst } from './walk'

const SHOULD_ADD_SUFFIX_REGEXP = /(?<=<[a-z][^>/]*)$/i

const basicCompilerOptions = {
  mode: 'module',
  hoistStatic: true,
  cacheHandlers: true,
  prefixIdentifiers: true,
  inline: true,
} as const

type TemplateCompileFn = (
  src: string | RootNode,
  options?: CompilerOptions,
) => BaseCodegenResult

type VineCompileResult
  = (VaporCodegenResult | VDOMCodegenResult)
    & { templateParsedAst?: RootNode }
    & { imports?: ImportItem[] }

function getTemplateParsedAst(
  vineCompFnCtx: VineCompFnCtx,
  getParsedAst: boolean,
) {
  if (!getParsedAst) {
    return
  }

  const _parse = vineCompFnCtx.isVapor
    ? vaporParse
    : vdomParse

  return {
    templateParsedAst: _parse(vineCompFnCtx.templateSource, {
      parseMode: 'base',
      prefixIdentifiers: true,
      expressionPlugins: ['typescript'],
      onError: NOOP, // Error tolerance for template parsing
    }),
  }
}

function getTransformNegativeBoolPlugin(
  enableTransformBareAttrAsBool: Required<VineCompilerOptions>['vueCompilerOptions']['__enableTransformBareAttrAsBool'],
): NodeTransform[] {
  if (enableTransformBareAttrAsBool === false) {
    return []
  }

  return [
    transformBooleanProp(
      enableTransformBareAttrAsBool?.transformNegativeBool
        ? { constType: enableTransformBareAttrAsBool.constType }
        : undefined,
    ),
  ]
}

function getTransformAssetsUrlPlugin(
  enableTransformAssetsURL: Required<VineCompilerOptions>['vueCompilerOptions']['__enableTransformAssetsURL'],
): NodeTransform[] {
  return (
    enableTransformAssetsURL
      ? [transformAssetUrl, transformSrcset]
      : []
  )
}

function getQuasisNode(
  vineFnCompCtx: VineCompFnCtx,
) {
  return vineFnCompCtx.templateStringNode?.quasi.quasis[0]
}

function computeTemplateErrLocation(
  vineFileCtx: VineFileCtx,
  vineFnCompCtx: VineCompFnCtx,
  errLocation: VueSourceLocation,
) {
  const quasisNode = getQuasisNode(vineFnCompCtx)
  if (!quasisNode) {
    return
  }
  const mapper = lineColumn(
    vineFileCtx.fileMagicCode.original,
    { origin: 1 }, // Babel line/column is 1-based
  )
  const [templateStart] = getTemplateElementContentRange(quasisNode)
  const startOffset = templateStart + errLocation.start.offset
  const endOffset = templateStart + errLocation.end.offset
  const start = mapper.fromIndex(startOffset)
  const end = mapper.fromIndex(endOffset)
  if (!start || !end) {
    return
  }
  const [startColumn, endColumn]
    = (
      start.line === end.line
      && start.col === end.col
    )
      ? [1, Number.POSITIVE_INFINITY]
      : [start.col, end.col]

  const loc: SourceLocation = {
    identifierName: errLocation.source,
    filename: vineFileCtx.fileId,
    start: {
      line: start.line,
      column: startColumn,
      index: startOffset,
    },
    end: {
      line: end.line,
      column: endColumn,
      index: endOffset,
    },
  }
  return loc
}

function setVineTemplateAst(
  vineCompFnCtx: VineCompFnCtx,
  compileResult: ReturnType<typeof compileVineTemplate>,
) {
  const vineCompileResult = compileResult! as VineCompileResult
  const { templateParsedAst } = vineCompileResult!
  let ast = vineCompileResult!.ast

  // Vapor mode's `ast` is `RootIRNode`,
  // unwrap to `RootNode`
  if ('node' in ast) {
    ast = ast.node
  }

  vineCompFnCtx.templateAst = ast
  vineCompFnCtx.templateParsedAst = templateParsedAst

  // Walk the template AST to collect metadata for component context
  if (!ast) {
    return
  }

  // Collect template refs, component tags, and `<slot name="...">` names
  walkVueTemplateAst(ast, {
    enter(node) {
      if (node.type !== NodeTypes.ELEMENT) {
        return
      }

      // Collect all template ref literal names
      const maybeRef = node.props.find(
        prop => (
          prop.type === NodeTypes.ATTRIBUTE
          && prop.name === 'ref'
          && prop.value?.type === NodeTypes.TEXT
        ),
      ) as (AttributeNode | undefined)
      if (maybeRef?.value) {
        vineCompFnCtx.templateRefNames.add(maybeRef.value.content)
      }

      if (node.tagType === ElementTypes.COMPONENT) {
        vineCompFnCtx.templateComponentNames.add(node.tag)
      }
      else if (node.tagType === ElementTypes.SLOT) {
        const slotNameAttr = node.props.find(
          prop => (
            prop.type === NodeTypes.ATTRIBUTE
            && prop.name === 'name'
          ),
        ) as (AttributeNode | undefined)
        if (slotNameAttr?.value) {
          vineCompFnCtx.slotsNamesInTemplate.push(slotNameAttr.value.content)
        }
      }
    },
  })
}

export function compileVineTemplate(
  vineCompFnCtx: VineCompFnCtx,
  compilerHooks: VineCompilerHooks,
  params: Partial<CompilerOptions>,
  { ssr, getParsedAst = false }: {
    ssr: boolean
    getParsedAst?: boolean
  },
): (
  BaseCodegenResult
  & { templateParsedAst?: RootNode }
  & { imports?: ImportItem[] }
) | null {
  const { volar = false } = compilerHooks.getCompilerCtx()?.options ?? {}
  const {
    __enableTransformAssetsURL = true,
    __enableTransformBareAttrAsBool = { transformNegativeBool: true },
  } = compilerHooks.getCompilerCtx()
    ?.options
    ?.vueCompilerOptions ?? {}

  try {
    // vue/language-tools / #4583:
    if (volar && SHOULD_ADD_SUFFIX_REGEXP.test(vineCompFnCtx.templateSource)) {
      vineCompFnCtx.templateSource += '>'
    }

    const nodeTransforms = [
      ...getTransformAssetsUrlPlugin(__enableTransformAssetsURL),
      ...getTransformNegativeBoolPlugin(__enableTransformBareAttrAsBool),
    ]

    const compile = (
      ssr
        ? (compileSSR as TemplateCompileFn)
        : vineCompFnCtx.isVapor && !volar
          ? (compileVapor as TemplateCompileFn)
          : compileVDOM
    )

    try {
      const compileOptions = {
        ...basicCompilerOptions,
        ...params,
        nodeTransforms: nodeTransforms.concat(
          params.nodeTransforms ?? [],
        ),
      }

      const codegenResult = compile(
        vineCompFnCtx.templateSource,
        compileOptions,
      )
      const templateParsedAst = getTemplateParsedAst(
        vineCompFnCtx,
        getParsedAst,
      )
      const imports = vineCompFnCtx.isVapor && !volar
        ? ((codegenResult as VaporCodegenResult).ast).node.imports
        : (codegenResult as VDOMCodegenResult).ast.imports

      const result = {
        ...codegenResult,
        imports,
        ...templateParsedAst,
      }
      setVineTemplateAst(vineCompFnCtx, result)

      return result
    }
    catch (error) {
      compilerHooks.onError(
        vineErr(
          {
            vineCompFnCtx,
            vineFileCtx: vineCompFnCtx.fileCtx,
          },
          { msg: (error as Error).stack ?? String(error) },
        ),
      )
      return null
    }
  }
  catch {
    return null
  }
}

export function createTemplateCompileOptions(
  vineFileCtx: VineFileCtx,
  vineCompFnCtx: VineCompFnCtx,
  compilerHooks: VineCompilerHooks,
  inline: boolean = true,
): Partial<CompilerOptions> {
  return {
    inline,
    scopeId: `data-v-${vineCompFnCtx.scopeId}`,
    bindingMetadata: vineCompFnCtx.bindings,
    ...compilerHooks.getCompilerCtx()?.options?.vueCompilerOptions ?? {},
    onError: (e) => {
      compilerHooks.onError(
        vineErr(
          { vineFileCtx, vineCompFnCtx },
          {
            msg: `[Vine template compile error] ${e.message}`,
            location: e.loc && computeTemplateErrLocation(vineFileCtx, vineCompFnCtx, e.loc),
            rawVueTemplateLocation: e.loc,
          },
        ),
      )
    },
    onWarn: (e) => {
      compilerHooks.onWarn(
        vineWarn(
          { vineFileCtx, vineCompFnCtx },
          {
            msg: `[Vine template compile warning] ${e.message}`,
            location: e.loc && computeTemplateErrLocation(vineFileCtx, vineCompFnCtx, e.loc),
            rawVueTemplateLocation: e.loc,
          },
        ),
      )
    },
  }
}
