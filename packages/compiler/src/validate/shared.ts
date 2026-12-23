import type {
  CallExpression,
  Identifier,
  Node,
} from '@babel/types'
import type {
  MacroCallRecord,
  VineCompFnAstCollection,
  VineFileAstCollection,
} from '../ast-collect'
import type {
  MacroAssertCtx,
  VINE_MACRO_NAMES,
  VineValidatorCtx,
} from '../types'
import process from 'node:process'
import {
  isIdentifier,
  isObjectExpression,
} from '@babel/types'
import { getVineMacroCalleeName } from '../babel-helpers/ast'
import { vineErr } from '../diagnostics'
import { colorful } from '../utils/color-string'

export interface InternalVineValidatorCtx extends VineValidatorCtx {
  fileAstCollection: VineFileAstCollection
  compFnCollection?: VineCompFnAstCollection
}

export interface InternalMacroAssertCtx extends MacroAssertCtx {
  fileAstCollection: VineFileAstCollection
  compFnCollection?: VineCompFnAstCollection
}

export type VineValidator = (
  context: InternalVineValidatorCtx,
  fromNode: Node,
) => boolean

export type MacroAssert = (
  context: InternalMacroAssertCtx,
  macroCallNode: CallExpression,
  record?: MacroCallRecord,
) => boolean

export function wrapVineValidatorWithLog(validators: VineValidator[]): VineValidator[] {
  return process.env.VINE_DEV_VITEST === 'true'
    ? validators.map(validator => (...args: Parameters<VineValidator>) => {
        const isPass = validator(...args)
        // Bypass this ESLint is for local development to find out which test case is failed,
        // eslint-disable-next-line no-console
        console.log(`${
          colorful(' VINE VALIDATE ', ['bgGreen', 'white'])
        } ${validator.name} => ${
          colorful(isPass ? 'PASS' : 'FAIL', [isPass ? 'green' : 'red'])
        }`)
        return isPass
      })
    : validators
}

export function vitestLogMacroAssert(macroName: string, isPass: boolean): void {
  if (process.env.VINE_DEV_VITEST !== 'true') {
    return
  }
  // Bypass this ESLint is for local development to find out which assert is failed,
  // eslint-disable-next-line no-console
  console.log(`${
    colorful(' VINE MACRO ASSERT ', ['bgMagenta', 'white'])
  } ${macroName} => ${
    colorful(isPass ? 'PASS' : 'FAIL', [isPass ? 'green' : 'red'])
  }`)
}

export function assertMacroCallMustBeBare(
  { vineCompilerHooks, vineFileCtx }: InternalMacroAssertCtx,
  macroCallNode: CallExpression,
  record?: MacroCallRecord,
): boolean {
  const isBareCall = Boolean(record?.isBareCall)
  const isInsideVarDecl = Boolean(record?.parentVarDecl)

  const macroName = record?.calleeName ?? getVineMacroCalleeName(macroCallNode)
  const errMsg = (
    isInsideVarDecl
      ? `\`${macroName}\` macro call is not allowed to be inside a variable declaration`
      : `\`${macroName}\` call must be a bare call`
  )

  if (!isBareCall) {
    vineCompilerHooks.onError(
      vineErr(
        { vineFileCtx },
        {
          msg: errMsg,
          location: macroCallNode.loc,
        },
      ),
    )
  }

  return isBareCall
}

export function assertMacroCanOnlyHaveOneObjLiteralArg(
  { vineCompilerHooks, vineFileCtx }: MacroAssertCtx,
  macroCallNode: CallExpression,
): boolean {
  const macroCallArgsLength = macroCallNode.arguments.length
  const macroCallee = macroCallNode.callee as Identifier
  const errMsg = `\`${macroCallee.name}\` ${
    macroCallArgsLength > 1 ? 'can only' : 'must'
  } have one object literal argument`
  if (macroCallArgsLength === 1) {
    const theOnlyArg = macroCallNode.arguments[0]
    if (!isObjectExpression(theOnlyArg)) {
      vineCompilerHooks.onError(
        vineErr(
          { vineFileCtx },
          {
            msg: errMsg,
            location: theOnlyArg.loc,
          },
        ),
      )
      return false
    }
  }
  else {
    vineCompilerHooks.onError(
      vineErr(
        { vineFileCtx },
        {
          msg: errMsg,
          location: macroCallee.loc,
        },
      ),
    )
    return false
  }

  return true
}

export function assertMacroCanOnlyHaveOneTypeParam(
  { vineCompilerHooks, vineFileCtx }: MacroAssertCtx,
  macroCallNode: CallExpression,
): boolean {
  const macroCallee = macroCallNode.callee as Identifier
  const typeParams = macroCallNode.typeArguments?.params
  const typeParamsLength = typeParams?.length
  const errMsg = `\`${macroCallee.name}\` ${
    (typeParamsLength && typeParamsLength > 1) ? 'can only' : 'must'
  } have 1 type parameter`
  if (typeParamsLength !== 1) {
    vineCompilerHooks.onError(
      vineErr(
        { vineFileCtx },
        {
          msg: errMsg,
          location: macroCallNode.callee.loc,
        },
      ),
    )
    return false
  }
  return true
}

export function assertMacroVariableDeclarationMustBeIdentifier(
  { vineCompilerHooks, vineFileCtx }: VineValidatorCtx,
  macroName: VINE_MACRO_NAMES,
  macroCallNode: CallExpression,
  record?: MacroCallRecord,
  { isMustBeInsideVarDecl }: { isMustBeInsideVarDecl: boolean } = { isMustBeInsideVarDecl: false },
): boolean {
  const varDeclThatMayBeInsideNode = record?.parentVarDeclarator
  if (varDeclThatMayBeInsideNode) {
    if (!isIdentifier(varDeclThatMayBeInsideNode.id)) {
      vineCompilerHooks.onError(
        vineErr(
          { vineFileCtx },
          {
            msg: `the declaration of macro \`${macroName}\` call must be an identifier`,
            location: varDeclThatMayBeInsideNode.id.loc,
          },
        ),
      )
      return false
    }
  }
  else if (isMustBeInsideVarDecl) {
    vineCompilerHooks.onError(
      vineErr(
        { vineFileCtx },
        {
          msg: `the declaration of \`${macroName}\` macro call must be inside a variable declaration`,
          location: macroCallNode.loc,
        },
      ),
    )
    return false
  }
  return true
}
