import type {
  CallExpression,
  Identifier,
  Node,
} from '../ast'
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
import {
  getNodeLocation,
  getVineMacroCalleeName,
  isIdentifier,
  isObjectExpression,
} from '../ast'
import { vineErr } from '../diagnostics'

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
          location: getNodeLocation(vineFileCtx, macroCallNode),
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
            location: getNodeLocation(vineFileCtx, theOnlyArg),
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
          location: getNodeLocation(vineFileCtx, macroCallee),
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
          location: getNodeLocation(vineFileCtx, macroCallNode.callee),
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
            location: getNodeLocation(vineFileCtx, varDeclThatMayBeInsideNode.id),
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
          location: getNodeLocation(vineFileCtx, macroCallNode),
        },
      ),
    )
    return false
  }
  return true
}
