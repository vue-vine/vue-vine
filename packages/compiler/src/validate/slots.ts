import type {
  CallExpression,
  Identifier,
  ParamPattern,
  SourceLocation,
  TSMethodSignature,
  TSPropertySignature,
  TSTypeAnnotation,
  TSTypeLiteral,
} from '../ast'
import type { MacroCallRecord } from '../ast-collect'
import type { MacroAssertCtx } from '../types'
import type { InternalMacroAssertCtx } from './shared'
import {
  getNodeLocation,
  isIdentifier,
  isTSFunctionType,
  isTSMethodSignature,
  isTSPropertySignature,
  isTSTypeLiteral,
} from '../ast'
import { vineErr } from '../diagnostics'
import {
  assertMacroCanOnlyHaveOneTypeParam,
  assertMacroVariableDeclarationMustBeIdentifier,
} from './shared'

/**
 * Check if a slot function signature has at most one parameter named `props`
 * with a type annotation.
 */
function assertSlotFunctionSignature(
  validatorCtx: MacroAssertCtx,
  params: ParamPattern[],
  errorLocation: SourceLocation | null | undefined,
) {
  // Empty parameter in vineSlots declaration is allowed
  if (params.length === 0) {
    return true
  }

  const { vineCompilerHooks, vineFileCtx } = validatorCtx
  const errMsg = 'Function signature of `vineSlots` can only have one parameter named `props`'
  if (params.length > 1) {
    vineCompilerHooks.onError(
      vineErr(
        { vineFileCtx },
        {
          msg: errMsg,
          location: errorLocation,
        },
      ),
    )
    return false
  }

  const firstParam = params[0]
  let isNameNotProps = false
  if (
    !isIdentifier(firstParam)
    // eslint-disable-next-line no-cond-assign
    || (isNameNotProps = firstParam.name !== 'props')
  ) {
    vineCompilerHooks.onError(
      vineErr(
        { vineFileCtx },
        {
          msg: `${errMsg}${
            isNameNotProps
              ? `, and its parameter name must be \`props\`, but got \`${
                (firstParam as Identifier).name
              }\``
              : ''
          }`,
          location: getNodeLocation(vineFileCtx, firstParam),
        },
      ),
    )
    return false
  }

  const paramTypeAnnotation = (firstParam.typeAnnotation as TSTypeAnnotation)?.typeAnnotation
  if (!paramTypeAnnotation) {
    vineCompilerHooks.onError(
      vineErr(
        { vineFileCtx },
        {
          msg: errMsg,
          location: getNodeLocation(vineFileCtx, firstParam),
        },
      ),
    )
    return false
  }

  return true
}

function assertSlotMethodSignature(
  validatorCtx: MacroAssertCtx,
  methodSignature: TSMethodSignature,
) {
  return assertSlotFunctionSignature(
    validatorCtx,
    methodSignature.params,
    getNodeLocation(validatorCtx.vineFileCtx, methodSignature),
  )
}

function assertSlotPropertySignature(
  validatorCtx: MacroAssertCtx,
  propertySignature: TSPropertySignature,
) {
  const { vineCompilerHooks, vineFileCtx } = validatorCtx
  const typeAnnotation = propertySignature.typeAnnotation?.typeAnnotation
  if (!typeAnnotation || !isTSFunctionType(typeAnnotation)) {
    vineCompilerHooks.onError(
      vineErr(
        { vineFileCtx },
        {
          msg: 'Properties of `vineSlots` can only have function type annotation',
          location: getNodeLocation(vineFileCtx, propertySignature),
        },
      ),
    )
    return false
  }

  return assertSlotFunctionSignature(
    validatorCtx,
    typeAnnotation.params,
    getNodeLocation(vineFileCtx, typeAnnotation),
  )
}

export function assertVineSlotsUsage(
  validatorCtx: InternalMacroAssertCtx,
  macroCallNode: CallExpression,
  record?: MacroCallRecord,
): boolean {
  const { vineCompilerHooks, vineFileCtx } = validatorCtx
  let isVineSlotsUsageCorrect = true

  if (!assertMacroCanOnlyHaveOneTypeParam(validatorCtx, macroCallNode)) {
    isVineSlotsUsageCorrect = false
  }
  else {
    const typeParams = macroCallNode.typeArguments?.params
    const theOnlyTypeParam = typeParams?.[0]
    if (!isTSTypeLiteral(theOnlyTypeParam)) {
      vineCompilerHooks.onError(
        vineErr(
          { vineFileCtx },
          {
            msg: 'Vue Vine component function\'s vineSlots type must be object literal!',
            location: getNodeLocation(vineFileCtx, theOnlyTypeParam),
          },
        ),
      )
      isVineSlotsUsageCorrect = false
    }
    const slotSignatures = (theOnlyTypeParam as TSTypeLiteral)?.members ?? []
    if (!slotSignatures.every((prop) => {
      if (isTSMethodSignature(prop))
        return true

      if (
        isTSPropertySignature(prop)
        && isTSFunctionType(prop.typeAnnotation?.typeAnnotation)
      ) {
        return true
      }

      return false
    })) {
      isVineSlotsUsageCorrect = false
      vineCompilerHooks.onError(
        vineErr(
          { vineFileCtx },
          {
            msg: 'Every property of Vue Vine component function\'s `vineSlots` type must be function signature',
            location: getNodeLocation(vineFileCtx, theOnlyTypeParam),
          },
        ),
      )
    }

    (slotSignatures as (TSMethodSignature | TSPropertySignature)[])
      .forEach((signature) => {
        if (
          isTSMethodSignature(signature)
          && !assertSlotMethodSignature(validatorCtx, signature)
        ) {
          isVineSlotsUsageCorrect = false
        }
        else if (
          isTSPropertySignature(signature)
          && !assertSlotPropertySignature(validatorCtx, signature)
        ) {
          isVineSlotsUsageCorrect = false
        }
      })
  }

  if (
    !assertMacroVariableDeclarationMustBeIdentifier(
      validatorCtx,
      'vineSlots',
      macroCallNode,
      record,
    )
  ) {
    isVineSlotsUsageCorrect = false
  }

  return isVineSlotsUsageCorrect
}
