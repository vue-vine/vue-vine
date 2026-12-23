import type { BlockLikeStatement, Node } from '../../ast'
import type {
  MergedImportsMap,
  TemplateCompileComposer,
} from '../../template/compose'
import type { VineCompFnCtx, VineCompilerHooks, VineFileCtx } from '../../types'

export const IDENT_RE: RegExp = /^[_$a-z\xA0-\uFFFF][\w$\xA0-\uFFFF]*$/i
export const MODEL_ACCESSORS: readonly string[] = ['get', 'set']

export interface TransformContext {
  vineFileCtx: VineFileCtx
  compilerHooks: VineCompilerHooks
  inline: boolean
  ssr: boolean
  mergedImportsMap: MergedImportsMap
  templateComposer: TemplateCompileComposer
}

export interface SingleFnCompTransformCtx {
  vineCompFnCtx: VineCompFnCtx
  hasAwait: boolean
  vueImportsSpecs: Map<string, string>
  vineCompFnBody: BlockLikeStatement
  vineCompFnStart: number
  vineCompFnEnd: number
  firstStmt: Node
  lastStmt: Node

  isNeedUseDefaults: boolean
  // Flag used to track whether the `useDefaults` helper call has been prepended.
  isPrependedUseDefaults: boolean
}
