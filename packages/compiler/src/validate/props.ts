import type { Node } from '../ast'
import type { MacroCallRecord } from '../ast-collect'
import type { VineFnPickedInfo } from '../types'
import type { InternalVineValidatorCtx } from './shared'
import {
  getFunctionParams,
  getFunctionPickedInfos,
  getNodeLocation,
  isIdentifier,
  isObjectPattern,
  isObjectProperty,
  isRestElement,
  isStringLiteral,
  isTSPropertySignature,
  isTSTypeAnnotation,
  isTSTypeLiteral,
} from '../ast'
import { vineErr } from '../diagnostics'

/**
 * Validate `vineProp` macro calls inside a component function that does not use
 * formal parameter props.
 */
function validateVinePropMacroCalls(
  { vineCompilerHooks, vineFileCtx }: InternalVineValidatorCtx,
  vinePropCalls: MacroCallRecord[],
) {
  // Check vineProp macro call: if it is not `vineProp.withDefault`,
  // a single type parameter must be provided.
  let isVinePropCheckPass = true
  for (const record of vinePropCalls) {
    const { node, calleeName: macroCalleeName, parentVarDecl, parentVarDeclarator } = record
    if (!macroCalleeName) {
      continue
    }
    if (macroCalleeName !== 'vineProp.withDefault') {
      const typeParamsLength = node.typeArguments?.params.length
      if (typeParamsLength !== 1) {
        vineCompilerHooks.onError(
          vineErr(
            { vineFileCtx },
            {
              msg: `\`${macroCalleeName}\` macro call ${
                (typeParamsLength && typeParamsLength > 1)
                  ? 'can only'
                  : 'must'
              } have a type parameter to specify the prop\'s type`,
              location: getNodeLocation(vineFileCtx, node),
            },
          ),
        )
        isVinePropCheckPass = false
      }
    }
    else if (!node.arguments.length) {
      isVinePropCheckPass = false
      // `vineProp.withDefault` macro call must have at least 1 argument
      vineCompilerHooks.onError(
        vineErr(
          { vineFileCtx },
          {
            msg: `\`${macroCalleeName}\` macro call must have at least 1 argument`,
            location: getNodeLocation(vineFileCtx, node),
          },
        ),
      )
    }
    else if (node.arguments.length > 2) {
      isVinePropCheckPass = false
      // `vineProp.withDefault` macro call can only have at most 2 arguments
      vineCompilerHooks.onError(
        vineErr(
          { vineFileCtx },
          {
            msg: `\`${macroCalleeName}\` macro call can only have at most 2 arguments`,
            location: getNodeLocation(vineFileCtx, node),
          },
        ),
      )
    }

    if (!parentVarDecl || !parentVarDeclarator) {
      isVinePropCheckPass = false
      vineCompilerHooks.onError(
        vineErr(
          { vineFileCtx },
          {
            msg: '`vineProp` macro call must be inside a `const` variable declaration',
            location: getNodeLocation(vineFileCtx, node),
          },
        ),
      )
    }
    else {
      const isConst = parentVarDecl.kind === 'const'
      if (!isConst) {
        isVinePropCheckPass = false
        vineCompilerHooks.onError(
          vineErr(
            { vineFileCtx },
            {
              msg: '`vineProp` macro call must be inside a `const` declaration',
              location: getNodeLocation(vineFileCtx, parentVarDecl),
            },
          ),
        )
      }
      // The variable declarator must be an identifier; destructuring patterns are not allowed.
      if (!isIdentifier(parentVarDeclarator.id)) {
        isVinePropCheckPass = false
        vineCompilerHooks.onError(
          vineErr(
            { vineFileCtx },
            {
              msg: 'the declaration of `vineProp` macro call must be an identifier',
              location: getNodeLocation(vineFileCtx, parentVarDeclarator.id),
            },
          ),
        )
      }
    }
  }
  return isVinePropCheckPass
}

function validatePropsForSingleFC(
  validatorCtx: InternalVineValidatorCtx,
  {
    fnDeclNode: vineCompFnDecl,
    fnItselfNode,
  }: VineFnPickedInfo,
) {
  const { vineCompilerHooks, vineFileCtx, fileAstCollection } = validatorCtx
  const vineCompFnParams = fnItselfNode ? getFunctionParams(fnItselfNode) : []
  const vineCompFnParamsLength = vineCompFnParams.length
  const vinePropCalls = (fnItselfNode ? fileAstCollection.compFnCollections.get(fnItselfNode)?.vinePropCalls : undefined) ?? []

  if (vineCompFnParamsLength === 0) {
    return validateVinePropMacroCalls(validatorCtx, vinePropCalls)
  }
  else if (vineCompFnParamsLength === 1) {
    // Check Vine component function's formal parameter first:
    // it can only have one parameter, and it must have a type annotation.
    const theOnlyFormalParam = vineCompFnParams[0]
    let isCheckFormalParamsPropPass = true

    if (isObjectPattern(theOnlyFormalParam)) {
      // Make sure every destructured property is an identifier or string literal
      for (const property of theOnlyFormalParam.properties) {
        const isValidKey = (
          (isRestElement(property) && isIdentifier(property.argument))
          || (isObjectProperty(property) && (isIdentifier(property.key) || isStringLiteral(property.key)))
        )
        if (!isValidKey) {
          isCheckFormalParamsPropPass = false
          vineCompilerHooks.onError(
            vineErr(
              { vineFileCtx },
              {
                msg: 'Invalid property name when defining props with formal parameter!',
                location: getNodeLocation(vineFileCtx, theOnlyFormalParam),
              },
            ),
          )
        }

        // Error on nested destructuring
        if (
          isObjectProperty(property)
          && property.value.type.endsWith('Pattern')
          && property.value.type !== 'AssignmentPattern'
        ) {
          isCheckFormalParamsPropPass = false
          vineCompilerHooks.onError(
            vineErr(
              { vineFileCtx },
              {
                msg: 'When destructuring props on formal parameter, nested destructuring is not allowed',
                location: getNodeLocation(vineFileCtx, property),
              },
            ),
          )
        }
      }
    }

    const theOnlyFormalParamTypeAnnotation = (
      (
        'typeAnnotation' in theOnlyFormalParam
        && theOnlyFormalParam.typeAnnotation
      )
        ? theOnlyFormalParam.typeAnnotation
        : null
    )
    if (!theOnlyFormalParamTypeAnnotation) {
      vineCompilerHooks.onError(
        vineErr(
          { vineFileCtx },
          {
            msg: 'Vine component function\'s props must have a type annotation',
            location: getNodeLocation(vineFileCtx, theOnlyFormalParam),
          },
        ),
      )
      isCheckFormalParamsPropPass = false
    }
    if (
      isTSTypeAnnotation(theOnlyFormalParamTypeAnnotation)
      && isTSTypeLiteral(theOnlyFormalParamTypeAnnotation.typeAnnotation)
    ) {
      // The object literal's properties must all be 'TSPropertySignature'
      // and its key must be string literal or identifier.
      const propsTypeAnnotation = theOnlyFormalParamTypeAnnotation.typeAnnotation
      const isTSTypeAnnotationValid = propsTypeAnnotation.members.every(
        member => (
          isTSPropertySignature(member)
          && (
            isStringLiteral(member.key)
            || isIdentifier(member.key)
          )
        ),
      )
      if (!isTSTypeAnnotationValid) {
        vineCompilerHooks.onError(
          vineErr(
            { vineFileCtx },
            {
              msg: 'When Vine component function\'s props type annotation is an object literal, '
                + 'properties\' key must be an identifier or a string literal',
              location: getNodeLocation(vineFileCtx, propsTypeAnnotation),
            },
          ),
        )
        isCheckFormalParamsPropPass = false
      }
    }

    // Report any `vineProp` macro calls because mixing both definition styles is disallowed.
    for (const { node } of vinePropCalls) {
      vineCompilerHooks.onError(
        vineErr(
          { vineFileCtx },
          {
            msg: '`vineProp` macro calls is not allowed when props with props formal parameter defined',
            location: getNodeLocation(vineFileCtx, node),
          },
        ),
      )
      isCheckFormalParamsPropPass = false
    }

    return isCheckFormalParamsPropPass
  }
  vineCompilerHooks.onError(
    vineErr(
      { vineFileCtx },
      {
        msg: 'Vine component function can only have one parameter',
        location: getNodeLocation(vineFileCtx, vineCompFnDecl),
      },
    ),
  )
  return false
}

export function validateVineFunctionCompProps(
  validatorCtx: InternalVineValidatorCtx,
  vineCompFnDecl: Node,
): boolean {
  const vineFnInfos = validatorCtx.fileAstCollection.fnDeclInfos.get(vineCompFnDecl)
    ?? getFunctionPickedInfos(vineCompFnDecl)
  const results = vineFnInfos.map(
    vineFnInfo => validatePropsForSingleFC(
      validatorCtx,
      vineFnInfo,
    ),
  )

  return results.every(Boolean)
}
