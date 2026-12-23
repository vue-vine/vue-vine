import type { BindingTypes } from '@vue/compiler-dom'
import type { VineCompFnAstCollection } from '../ast-collect'
import type {
  VineAnalyzeCtx as AnalyzeCtx,
  BabelFunctionNodeTypes,
} from '../types'

export interface TopLevelBindingEntry {
  name: string
  type: BindingTypes
  overwrite: boolean
}

export interface InternalAnalyzeCtx extends AnalyzeCtx {
  compFnCollection?: VineCompFnAstCollection
  topLevelBindings: TopLevelBindingEntry[]
}

export type InternalAnalyzeRunner = (
  analyzeCtx: InternalAnalyzeCtx,
  fnItselfNode: BabelFunctionNodeTypes,
) => void
