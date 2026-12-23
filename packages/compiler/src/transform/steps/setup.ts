import type { SingleFnCompTransformCtx, TransformContext } from './types'
import { isReturnStatement } from '@babel/types'
import { getCompFnAstCollection } from '../../ast-collect'
import { isStatementContainsVineMacroCall } from '../../babel-helpers/ast'
import { WITH_ASYNC_CONTEXT_HELPER } from '../../constants'
import { compileCSSVars } from '../../style/transform-css-var'
import { removeRange, replaceRange, showIf } from '../../utils'
import { mayContainAwaitExpr, wrapWithAsyncContext } from '../utils'

export function generateAsyncContext(
  transformCtx: TransformContext,
  fnTransformCtx: SingleFnCompTransformCtx,
): void {
  const { vueImportsSpecs, vineCompFnBody, firstStmt } = fnTransformCtx
  const ms = transformCtx.vineFileCtx.fileMagicCode

  // Handle component's setup logic from function body
  for (const vineFnBodyStmt of vineCompFnBody.body) {
    const mayContain = mayContainAwaitExpr(vineFnBodyStmt)
    if (!mayContain || !mayContain.awaitExpr) {
      continue
    }

    // Has await expression in function body root level statements,
    // so we need to add 'withAsyncContext' helper imported from 'vue'
    vueImportsSpecs.set(WITH_ASYNC_CONTEXT_HELPER, `_${WITH_ASYNC_CONTEXT_HELPER}`)

    const { awaitExpr, isNeedResult } = mayContain
    fnTransformCtx.hasAwait = true
    replaceRange(
      ms,
      awaitExpr.start!,
      awaitExpr.end!,
      wrapWithAsyncContext(
        isNeedResult,
        ms.original.slice(
          awaitExpr.argument.start!,
          awaitExpr.argument.end!,
        ),
      ),
    )
  }

  // Insert variables required by async context generated code
  if (fnTransformCtx.hasAwait) {
    ms.prependLeft(
      firstStmt.start!,
      'let __temp, __restore;\n',
    )
  }
}

export function onlyRemainFunctionBody(
  transformCtx: TransformContext,
  fnTransformCtx: SingleFnCompTransformCtx,
): void {
  const ms = transformCtx.vineFileCtx.fileMagicCode
  const {
    vineCompFnStart,
    vineCompFnEnd,
    firstStmt,
    lastStmt,
  } = fnTransformCtx

  // Replace the original function declaration start to its body's first statement's start,
  // and the last statement's end to the function declaration end.
  // Wrap all body statements into a `setup(...) { ... }`
  removeRange(ms, vineCompFnStart, firstStmt.start!)
  removeRange(ms, lastStmt.end!, vineCompFnEnd)
}

export function removeStatementsContainsMacro(
  transformCtx: TransformContext,
  fnTransformCtx: SingleFnCompTransformCtx,
): void {
  const { vineCompFnBody, vineCompFnCtx } = fnTransformCtx
  const ms = transformCtx.vineFileCtx.fileMagicCode
  const macroCallStmts = getCompFnAstCollection(
    transformCtx.vineFileCtx,
    vineCompFnCtx.fnItselfNode,
  )?.macroCallStmts

  // Remove all statements that contain macro calls
  vineCompFnBody.body.forEach((stmt) => {
    if (
      (macroCallStmts ? macroCallStmts.has(stmt) : isStatementContainsVineMacroCall(stmt))
      || isReturnStatement(stmt)
    ) {
      removeRange(ms, stmt.start!, stmt.end!)
    }
  })
}

export function buildSetupFormalParams(
  transformCtx: TransformContext,
  fnTransformCtx: SingleFnCompTransformCtx,
): void {
  const { vineCompFnCtx, firstStmt, lastStmt } = fnTransformCtx
  const ms = transformCtx.vineFileCtx.fileMagicCode

  // Build formal parameters of `setup` function
  const setupCtxDestructFormalParams: {
    field: string
    alias?: string
  }[] = []
  if (vineCompFnCtx.emits.length > 0) {
    setupCtxDestructFormalParams.push({
      field: 'emit',
      alias: '__emit',
    })
    ms.prependLeft(
      firstStmt.start!,
      `const ${vineCompFnCtx.emitsAlias} = __emit;\n`,
    )
  }

  // Always add `expose` to the setup context destructuring
  setupCtxDestructFormalParams.push({
    field: 'expose',
    alias: '__expose',
  })

  const setupFormalParams = `__props${
    setupCtxDestructFormalParams.length > 0
      ? `, { ${
        setupCtxDestructFormalParams.map(
          ({ field, alias }) => `${field}${showIf(Boolean(alias), `: ${alias}`)}`,
        ).join(', ')
      } }`
      : ' /* No setup ctx destructuring */'
  }`

  ms.prependLeft(firstStmt.start!, `${vineCompFnCtx.isAsync ? 'async ' : ''}setup(${setupFormalParams}) {\n`)
  ms.appendRight(lastStmt.end!, '\n}')
}

export function generateUseCssVars(
  transformCtx: TransformContext,
  fnTransformCtx: SingleFnCompTransformCtx,
): void {
  const { inline } = transformCtx
  const { vineCompFnCtx, firstStmt } = fnTransformCtx
  const ms = transformCtx.vineFileCtx.fileMagicCode

  // Insert `useCssVars` helper function call
  if (
    Array.from(
      Object.entries(vineCompFnCtx.cssBindings),
    ).length > 0
  ) {
    ms.prependLeft(
      firstStmt.start!,
      `\n${compileCSSVars(vineCompFnCtx, inline)}\n`,
    )
  }
}

export function generateSetupReturns(
  transformCtx: TransformContext,
  fnTransformCtx: SingleFnCompTransformCtx,
): void {
  const { vineFileCtx, templateComposer, mergedImportsMap } = transformCtx
  const { vineCompFnCtx, lastStmt } = fnTransformCtx
  const { compileSetupFnReturns } = templateComposer
  const ms = transformCtx.vineFileCtx.fileMagicCode

  const setupFnReturns = compileSetupFnReturns({
    vineFileCtx,
    vineCompFnCtx,
    mergedImportsMap,
  })

  // Insert setup function's return statement
  ms.appendRight(lastStmt.end!, `\n${
    transformCtx.inline && vineCompFnCtx.isVapor
      ? '' // Vapor mode has already generated return statement
      : 'return '
  }${setupFnReturns};`)
}
