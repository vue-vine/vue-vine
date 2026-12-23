import type { CallExpression, Node } from '../ast'
import type { MacroCallRecord } from '../ast-collect'
import type { VineValidatorCtx } from '../types'
import type { InternalVineValidatorCtx } from './shared'
import {
  getNodeLocation,
  isArrayPattern,
  isIdentifier,
  isObjectExpression,
  isObjectProperty,
  isStringLiteral,
} from '../ast'
import { vineErr, vineWarn } from '../diagnostics'

interface VineModelValidateCtx {
  hasDefaultModel: boolean
}

/**
 * Assert vineModel variable declaration.
 * vineModel supports both Identifier and ArrayPattern (for destructuring modifiers).
 * - `const value = vineModel()` - Identifier
 * - `const [value, modifiers] = vineModel()` - ArrayPattern with at most 2 elements
 */
function assertVineModelVariableDeclaration(
  { vineCompilerHooks, vineFileCtx }: VineValidatorCtx,
  macroCallNode: CallExpression,
  record?: MacroCallRecord,
): boolean {
  const varDeclNode = record?.parentVarDeclarator

  if (!varDeclNode) {
    vineCompilerHooks.onError(
      vineErr(
        { vineFileCtx },
        {
          msg: 'the declaration of `vineModel` macro call must be inside a variable declaration',
          location: getNodeLocation(vineFileCtx, macroCallNode),
        },
      ),
    )
    return false
  }

  const varDeclId = varDeclNode.id

  // Allow Identifier: `const value = vineModel()`
  if (isIdentifier(varDeclId)) {
    return true
  }

  // Allow ArrayPattern: `const [value, modifiers] = vineModel()`
  if (isArrayPattern(varDeclId)) {
    const elements = varDeclId.elements

    // ArrayPattern must have at least 1 and at most 2 elements
    if (elements.length === 0 || elements.length > 2) {
      vineCompilerHooks.onError(
        vineErr(
          { vineFileCtx },
          {
            msg: '`vineModel` array destructuring must have 1 or 2 elements: [modelRef] or [modelRef, modifiers]',
            location: getNodeLocation(vineFileCtx, varDeclId),
          },
        ),
      )
      return false
    }

    // First element (model ref) must be an Identifier
    const firstElement = elements[0]
    if (!firstElement || !isIdentifier(firstElement)) {
      vineCompilerHooks.onError(
        vineErr(
          { vineFileCtx },
          {
            msg: 'the first element of `vineModel` array destructuring must be an identifier for model ref',
            location: getNodeLocation(vineFileCtx, firstElement ?? varDeclId),
          },
        ),
      )
      return false
    }

    // Second element (modifiers) must be an Identifier if present
    if (elements.length === 2) {
      const secondElement = elements[1]
      if (!secondElement || !isIdentifier(secondElement)) {
        vineCompilerHooks.onError(
          vineErr(
            { vineFileCtx },
            {
              msg: 'the second element of `vineModel` array destructuring must be an identifier for modifiers',
              location: getNodeLocation(vineFileCtx, secondElement ?? varDeclId),
            },
          ),
        )
        return false
      }
    }

    return true
  }

  // Other patterns are not allowed
  vineCompilerHooks.onError(
    vineErr(
      { vineFileCtx },
      {
        msg: 'the declaration of `vineModel` macro call must be an identifier or array destructuring pattern',
        location: getNodeLocation(vineFileCtx, varDeclId),
      },
    ),
  )
  return false
}

function assertVineModelDefaultDuplicated(
  validatorCtx: VineValidatorCtx,
  modelCtx: VineModelValidateCtx,
  macroCallNode: CallExpression,
  extraAssert: {
    isInsideVarDecl: boolean
  },
) {
  const { vineCompilerHooks, vineFileCtx } = validatorCtx
  const macroCallArgs = macroCallNode.arguments

  const isAlreadyHasDefault = modelCtx.hasDefaultModel
  let isThisOneAsDefault = false

  const isExtraAssertValid = Object.values(extraAssert).every(Boolean)

  // Judge if the current `vineModel` is treated as a default model
  if (macroCallArgs?.length === 0 && isExtraAssertValid) {
    isThisOneAsDefault = true
  }
  else if (
    macroCallArgs?.length === 1
    && isObjectExpression(macroCallArgs[0])
    && isExtraAssertValid
  ) {
    isThisOneAsDefault = true
  }

  if (isThisOneAsDefault) {
    if (isAlreadyHasDefault) {
      vineCompilerHooks.onError(
        vineErr(
          { vineFileCtx },
          {
            msg: 'Vue Vine component function can only have one default model',
            location: getNodeLocation(vineFileCtx, macroCallNode),
          },
        ),
      )
      return false
    }

    // Got the first and the only default model
    modelCtx.hasDefaultModel = true
  }

  return true
}

function assertVineModelUsage(
  validatorCtx: VineValidatorCtx,
  modelCtx: VineModelValidateCtx,
  macroCallNode: CallExpression,
  record?: MacroCallRecord,
) {
  const { vineCompilerHooks, vineFileCtx } = validatorCtx
  let isVineModelUsageCorrect = true

  const typeParams = macroCallNode.typeArguments?.params
  const macroCallArgs = macroCallNode.arguments
  const firstArg = macroCallArgs?.[0]
  const lastArg = macroCallArgs?.[macroCallArgs.length - 1]

  if (firstArg) {
    if (isObjectExpression(firstArg)) {
      // PASS for this check
    }
    else if (!isStringLiteral(firstArg)) {
      vineCompilerHooks.onError(
        vineErr(
          { vineFileCtx },
          {
            msg: 'The given vineModel name must be a string literal',
            location: getNodeLocation(vineFileCtx, firstArg),
          },
        ),
      )
    }
  }

  if (typeParams?.length === 0) {
    // vineModel can be called without type parameter and argument,
    // if so, it's a `Ref<unknown>` type and user will notice that during reference it.
    // But we can give a warning here.
    if (macroCallArgs?.length === 0) {
      vineCompilerHooks.onWarn(
        vineWarn(
          { vineFileCtx },
          {
            msg: '`vineModel` without type parameter will receive a `Ref<unknown>`.',
            location: getNodeLocation(vineFileCtx, macroCallNode),
          },
        ),
      )
    }
    // Check the last argument, i.e. the options object literal
    // if there's not a 'default' field, report an error for no type parameter defined
    else if (
      isObjectExpression(lastArg)
      && !lastArg.properties.some(prop => (
        isObjectProperty(prop)
        && isIdentifier(prop.key)
        && prop.key.name === 'default'
      ))
    ) {
      vineCompilerHooks.onError(
        vineErr(
          { vineFileCtx },
          {
            msg: 'If `vineModel` macro call doesn\'t have type parameter, it must have a `default` field in options',
            location: getNodeLocation(vineFileCtx, lastArg),
          },
        ),
      )
      isVineModelUsageCorrect = false
    }
  }

  let isInsideVarDecl = false

  // vineModel macro call must be inside a variable declaration
  // Supports both Identifier and ArrayPattern (for destructuring modifiers)
  if (!assertVineModelVariableDeclaration(validatorCtx, macroCallNode, record)) {
    isVineModelUsageCorrect = false
  }
  else {
    isInsideVarDecl = true
  }

  // Check the at most 2 arguments of `vineModel` macro call
  if (macroCallArgs?.length > 2) {
    vineCompilerHooks.onError(
      vineErr(
        { vineFileCtx },
        {
          msg: '`vineModel` macro call can only have at most 2 arguments',
          location: getNodeLocation(vineFileCtx, macroCallNode),
        },
      ),
    )
    isVineModelUsageCorrect = false
  }
  else {
    isVineModelUsageCorrect = assertVineModelDefaultDuplicated(
      validatorCtx,
      modelCtx,
      macroCallNode,
      {
        isInsideVarDecl,
      },
    )
  }

  return isVineModelUsageCorrect
}

export function validateVineModel(
  validatorCtx: InternalVineValidatorCtx,
  _vineCompFn: Node,
): boolean {
  const vineModelMacroCalls = validatorCtx.compFnCollection?.vineModelCalls ?? []

  let isVineModelUsageCorrect = true
  const modelCtx: VineModelValidateCtx = {
    hasDefaultModel: false,
  }
  for (const record of vineModelMacroCalls) {
    // Assert every `vineModel` macro call
    if (!assertVineModelUsage(
      validatorCtx,
      modelCtx,
      record.node,
      record,
    )) {
      isVineModelUsageCorrect = false
    }
  }

  return isVineModelUsageCorrect
}
