import type { Node } from '@babel/types'
import type { VineCompFnAstCollection, VineFileAstCollection } from '../ast-collect'
import type { VineCompilerHooks, VineFileCtx } from '../types'
import type { InternalVineValidatorCtx, VineValidator } from './shared'
import { getOrCollectFileAst } from '../ast-collect'
import {
  getFunctionPickedInfos,
  isTagTemplateStringContainsInterpolation,
} from '../babel-helpers/ast'
import { vineErr } from '../diagnostics'
import { validateMacrosUsage } from './macros'
import { validateVineModel } from './model'
import { validateVineFunctionCompProps } from './props'
import { wrapVineValidatorWithLog } from './shared'

/**
 * Vine macro calls must be inside a valid Vine component function.
 */
function validateNoOutsideMacroCalls(
  { vineCompilerHooks, vineFileCtx, fileAstCollection }: InternalVineValidatorCtx,
  _root: Node,
) {
  const { outsideMacroCalls } = fileAstCollection
  for (const node of outsideMacroCalls) {
    vineCompilerHooks.onError(
      vineErr(
        { vineFileCtx },
        {
          msg: 'Vine macro calls must be inside Vue Vine component function!',
          location: node.loc,
        },
      ),
    )
  }
  return outsideMacroCalls.length === 0
}

/**
 * Check vine tagged template string usage:
 * it can only be called once inside a vine component function,
 * and it cannot contain any interpolation.
 */
function validateVineTemplateStringUsage(
  { vineCompilerHooks, vineFileCtx, compFnCollection }: InternalVineValidatorCtx,
  _vineCompFn: Node,
) {
  let isVineTemplateUsagePass = true
  let vineTemplateStrCount = 0
  const vineTemplateStrings = compFnCollection?.vineTemplateStrings ?? []
  for (const node of vineTemplateStrings) {
    vineTemplateStrCount += 1
    if (vineTemplateStrCount > 1) {
      vineCompilerHooks.onError(
        vineErr(
          { vineFileCtx },
          {
            msg: 'Multiple vine tagged template are not allowed inside Vine component function',
            location: node.loc,
          },
        ),
      )
      isVineTemplateUsagePass = false
    }
    if (isTagTemplateStringContainsInterpolation(node)) {
      vineCompilerHooks.onError(
        vineErr(
          { vineFileCtx },
          {
            msg: 'Vine template string are not allowed to contain interpolation!',
            location: node.loc,
          },
        ),
      )
      isVineTemplateUsagePass = false
    }
  }
  return isVineTemplateUsagePass
}

const validatesFromRoot: VineValidator[] = wrapVineValidatorWithLog([
  validateNoOutsideMacroCalls,
])

const validatesFromVineFnItself: VineValidator[] = wrapVineValidatorWithLog([
  validateVineTemplateStringUsage,
  validateMacrosUsage,
  validateVineModel,
])

const validatesFromVineFnDecl: VineValidator[] = wrapVineValidatorWithLog([
  validateVineFunctionCompProps,
])

function createVineValidator(
  vineCompilerHooks: VineCompilerHooks,
  vineFileCtx: VineFileCtx,
  vineCompFns: Node[],
  fileAstCollection: VineFileAstCollection,
) {
  return (
    validates: VineValidator[],
    fromNode: Node,
    compFnCollection?: VineCompFnAstCollection,
  ) => {
    const ctx: InternalVineValidatorCtx = {
      vineCompilerHooks,
      vineFileCtx,
      vineCompFns,
      fileAstCollection,
      compFnCollection,
    }
    let hasErr = false
    for (const validateFn of validates) {
      if (!validateFn(ctx, fromNode)) {
        hasErr = true
      }
    }
    return hasErr
  }
}

export function validateVine(
  compilerHooks: VineCompilerHooks,
  vineFileCtx: VineFileCtx,
  vineCompFnDecls: Node[],
): boolean {
  const fileAstCollection = getOrCollectFileAst(vineFileCtx, vineCompFnDecls)
  const findValidateError = createVineValidator(compilerHooks, vineFileCtx, vineCompFnDecls, fileAstCollection)
  if (findValidateError(validatesFromRoot, vineFileCtx.root)) {
    return false
  }

  // Collect all errors across component functions without exiting early.
  let hasErrInVineCompFns = false
  for (const vineCompFnDecl of vineCompFnDecls) {
    const vineFnInfos = fileAstCollection.fnDeclInfos.get(vineCompFnDecl)
      ?? getFunctionPickedInfos(vineCompFnDecl)
    vineFnInfos.forEach(({ fnDeclNode, fnItselfNode }) => {
      const compFnCollection = fnItselfNode
        ? fileAstCollection.compFnCollections.get(fnItselfNode)
        : undefined
      const hasErrInDecl = findValidateError(validatesFromVineFnDecl, fnDeclNode, compFnCollection)
      if (hasErrInDecl) {
        hasErrInVineCompFns = true
      }
      if (!fnItselfNode) {
        return
      }
      const hasErrInFnItself = findValidateError(validatesFromVineFnItself, fnItselfNode, compFnCollection)
      if (hasErrInFnItself) {
        hasErrInVineCompFns = true
      }
    })
  }

  return !hasErrInVineCompFns
}
