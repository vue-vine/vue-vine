import type {
  ArrayExpression,
  CallExpression,
  Identifier,
  Node,
  TSTypeLiteral,
} from '../ast'
import type { BaseCountingMacroName, MacroCallRecord } from '../ast-collect'
import type { MacroAssertCtx } from '../types'
import type {
  InternalMacroAssertCtx,
  InternalVineValidatorCtx,
  MacroAssert,
} from './shared'
import {
  getNodeLocation,
  isArrayExpression,
  isIdentifier,
  isStringLiteral,
  isTaggedTemplateExpression,
  isTemplateLiteral,
  isTSPropertySignature,
  isTSTypeLiteral,
} from '../ast'
import {
  CAN_BE_CALLED_MULTI_TIMES_MACROS,
  SUPPORTED_CSS_LANGS,
} from '../constants'
import { vineErr } from '../diagnostics'
import {
  assertMacroCallMustBeBare,
  assertMacroCanOnlyHaveOneObjLiteralArg,
  assertMacroVariableDeclarationMustBeIdentifier,
} from './shared'
import { assertVineSlotsUsage } from './slots'

function assertVineStyleUsage(
  { vineCompilerHooks, vineFileCtx }: MacroAssertCtx,
  vineStyleMacroCallNode: CallExpression,
) {
  const vineStyleArgsLength = vineStyleMacroCallNode.arguments.length
  const macroCallee = vineStyleMacroCallNode.callee as Identifier
  if (vineStyleArgsLength !== 1) {
    vineCompilerHooks.onError(
      vineErr(
        { vineFileCtx },
        {
          msg: `\`vineStyle\` ${
            vineStyleArgsLength > 1
              ? 'can only'
              : 'must'
          } have one string argument'`,
          location: getNodeLocation(vineFileCtx, macroCallee),
        },
      ),
    )
    return false
  }

  const theOnlyArg = vineStyleMacroCallNode.arguments[0]
  if (isStringLiteral(theOnlyArg)) {
    // Pass, simple string literal is allowed.
  }
  else if (isTemplateLiteral(theOnlyArg)) {
    if (theOnlyArg.expressions.length > 0) {
      vineCompilerHooks.onError(
        vineErr(
          { vineFileCtx },
          {
            msg: 'vineStyle argument must be a plain string, template string interpolation is not allowed',
            location: getNodeLocation(vineFileCtx, theOnlyArg),
          },
        ),
      )
      return false
    }
  }
  else if (isTaggedTemplateExpression(theOnlyArg)) {
    if (
      theOnlyArg.tag
      && isIdentifier(theOnlyArg.tag)
      && !(SUPPORTED_CSS_LANGS as readonly string[]).includes(theOnlyArg.tag.name)
    ) {
      vineCompilerHooks.onError(
        vineErr(
          { vineFileCtx },
          {
            msg: 'vineStyle CSS language only supports: `css`, `scss`, `sass`, `less`, `stylus` and `postcss`',
            location: getNodeLocation(vineFileCtx, theOnlyArg.tag),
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
          msg: 'vineStyle\'s argument can only be string',
          location: getNodeLocation(vineFileCtx, theOnlyArg),
        },
      ),
    )
    return false
  }
  return true
}

function assertVineEmitsUsage(
  validatorCtx: InternalMacroAssertCtx,
  macroCallNode: CallExpression,
  record?: MacroCallRecord,
) {
  const { vineCompilerHooks, vineFileCtx } = validatorCtx
  let isVineEmitsUsageCorrect = true

  const callArgs = macroCallNode.arguments
  const typeParams = macroCallNode.typeArguments?.params
  if (!typeParams || typeParams.length === 0) {
    // No type parameter and no argument is invalid usage
    // because it does not provide emits keys for the Vue component.
    const isVineEmitsArgCorrect = !!(
      callArgs.length === 1
      && isArrayExpression(callArgs[0])
      && (callArgs[0] as ArrayExpression).elements.every(el => isStringLiteral(el))
    )

    if (!isVineEmitsArgCorrect) {
      vineCompilerHooks.onError(
        vineErr(
          { vineFileCtx },
          {
            msg: '`vineEmits` macro must have a type parameter or an array of string for event names',
            location: getNodeLocation(vineFileCtx, callArgs[0]),
          },
        ),
      )
    }

    isVineEmitsUsageCorrect = isVineEmitsArgCorrect
  }
  else {
    const theOnlyTypeParam = typeParams?.[0]
    if (!isTSTypeLiteral(theOnlyTypeParam)) {
      vineCompilerHooks.onError(
        vineErr(
          { vineFileCtx },
          {
            msg: 'Vue Vine component function\'s vineEmits type must be object literal!',
            location: getNodeLocation(vineFileCtx, theOnlyTypeParam),
          },
        ),
      )
      isVineEmitsUsageCorrect = false
    }
    const properties = (theOnlyTypeParam as TSTypeLiteral)?.members
    if (!properties.every(prop => isTSPropertySignature(prop))) {
      isVineEmitsUsageCorrect = false
      vineCompilerHooks.onError(
        vineErr(
          { vineFileCtx },
          {
            msg: 'Vue Vine component function\'s vineEmits type must be object literal! '
              + 'And all properties\' key must be string literal or identifier',
            location: getNodeLocation(vineFileCtx, theOnlyTypeParam),
          },
        ),
      )
    }
  }

  if (
    !assertMacroVariableDeclarationMustBeIdentifier(
      validatorCtx,
      'vineEmits',
      macroCallNode,
      record,
    )
  ) {
    isVineEmitsUsageCorrect = false
  }

  return isVineEmitsUsageCorrect
}

const MACRO_ASSERTS_MAP: Record<BaseCountingMacroName, MacroAssert[]> = {
  vineStyle: [
    assertVineStyleUsage,
  ],
  vineEmits: [
    assertVineEmitsUsage,
  ],
  vineSlots: [
    assertVineSlotsUsage,
  ],
  vineExpose: [
    assertMacroCallMustBeBare,
  ],
  vineOptions: [
    assertMacroCanOnlyHaveOneObjLiteralArg,
    assertMacroCallMustBeBare,
  ],
  vineCustomElement: [
    assertMacroCallMustBeBare,
  ],
  vineValidators: [
    assertMacroCanOnlyHaveOneObjLiteralArg,
    assertMacroCallMustBeBare,
  ],
}

export function validateMacrosUsage(
  validatorCtx: InternalVineValidatorCtx,
  vineCompFn: Node,
): boolean {
  const { vineCompilerHooks, vineFileCtx, compFnCollection } = validatorCtx

  let isCountCorrect = true
  const countingMacros = compFnCollection?.countingMacros
  const macroNames = Object.keys(MACRO_ASSERTS_MAP) as BaseCountingMacroName[]

  // Check if a macro is called only once
  for (const macroName of macroNames) {
    if (CAN_BE_CALLED_MULTI_TIMES_MACROS.includes(macroName)) {
      continue
    }
    const records = countingMacros?.[macroName]
    if (records && records.length > 1) {
      const lastRecord = records[records.length - 1]
      vineCompilerHooks.onError(
        vineErr(
          { vineFileCtx },
          {
            msg: `Multiple \`${macroName}\` calls are not allowed inside Vine component function`,
            location: getNodeLocation(vineFileCtx, lastRecord.node),
          },
        ),
      )
      isCountCorrect = false
    }
  }

  let isAssertsPass = true
  const assertCtx: InternalMacroAssertCtx = {
    ...validatorCtx,
    fromVineCompFnNode: vineCompFn,
  }
  for (const macroName of macroNames) {
    const records = countingMacros?.[macroName]
    const lastRecord = records && records.length > 0 ? records[records.length - 1] : undefined
    const asserts = MACRO_ASSERTS_MAP[macroName]
    for (const assert of asserts) {
      const isPass = lastRecord
        ? assert(assertCtx, lastRecord.node, lastRecord)
        : true
      if (!isPass) {
        isAssertsPass = false
      }
    }
  }

  return isCountCorrect && isAssertsPass
}
