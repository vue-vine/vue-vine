import type {
  Identifier,
  Node,
  ObjectPattern,
  StringLiteral,
  TSPropertySignature,
  TSTypeParameterDeclaration,
} from '../ast'
import type {
  Nil,
  TsMorphCache,
  VINE_MACRO_NAMES,
  VineCompFnCtx,
  VineCompilerHooks,
  VineDestructuredProp,
  VineFileCtx,
  VinePropMeta,
} from '../types'
import type { InternalAnalyzeRunner } from './types'
import {
  getFunctionParams,
  getLeadingBlockComments,
  getNodeLocation,
  getVinePropCallTypeParams,
  isAssignmentPattern,
  isBooleanLiteral,
  isFunctionNode,
  isIdentifier,
  isObjectExpression,
  isObjectMethod,
  isObjectPattern,
  isObjectProperty,
  isRestElement,
  isStringLiteral,
  isTSTypeAnnotation,
  isTSTypeLiteral,
  tryInferExpressionTSType,
} from '../ast'
import { VineBindingTypes } from '../constants'
import { vineErr } from '../diagnostics'
import { checkForBoolean, resolveVineCompFnProps } from '../ts-morph/resolve-type'
import { VinePropsDefinitionBy } from '../types'
import { isBasicBoolTypeNames } from '../utils'
import { analyzeStaticPropType, resolveStaticSameFileProps } from './props-static'

function applyPropSignatureToCtx(params: {
  vineFileCtx: VineFileCtx
  vineCompFnCtx: VineCompFnCtx
  member: TSPropertySignature
  key: Identifier | StringLiteral
  isMaybeBool: boolean
  defaultsFromDestructuredProps: Record<string, Node>
}): void {
  const {
    vineFileCtx,
    vineCompFnCtx,
    member,
    key,
    isMaybeBool,
    defaultsFromDestructuredProps,
  } = params
  if (!member.typeAnnotation) {
    return
  }

  const propName = isIdentifier(key) ? key.name : key.value
  const propType = vineFileCtx.getAstNodeContent(member.typeAnnotation.typeAnnotation)
  const propMeta: VinePropMeta = {
    isFromMacroDefine: false,
    isRequired: member.optional === undefined ? true : !member.optional,
    isMaybeBool,
    typeAnnotationRaw: propType,
  }
  vineCompFnCtx.props[propName] = propMeta

  // Skip defining as PROPS binding if already defined at destructure.
  vineCompFnCtx.bindings[propName] ??= VineBindingTypes.PROPS

  if (defaultsFromDestructuredProps[propName]) {
    vineCompFnCtx.props[propName].default = defaultsFromDestructuredProps[propName]
  }
  if (!isIdentifier(key)) {
    vineCompFnCtx.props[propName].nameNeedQuoted = true
  }
}

function getTsMorph(
  vineCompilerHooks: VineCompilerHooks,
): TsMorphCache | undefined {
  const isTsMorphDisabled = vineCompilerHooks.getCompilerCtx().options.tsMorphOptions?.disabled
  if (isTsMorphDisabled) {
    return
  }

  if (!vineCompilerHooks.getTsMorph) {
    return
  }

  return vineCompilerHooks.getTsMorph()
}

export const analyzeVineProps: InternalAnalyzeRunner = (
  { vineCompilerHooks, vineCompFnCtx, vineFileCtx, compFnCollection },
  fnItselfNode,
) => {
  const formalParams = getFunctionParams(fnItselfNode)
  if (formalParams.length === 1) {
    // The Vine validator has guaranteed there is only one formal param,
    // whose type is `identifier` or `ObjectPattern` with a type annotation.
    // Save this parameter's name as `propsAlias` when not destructured.
    const propsFormalParam = formalParams[0] as (Identifier | ObjectPattern)
    const defaultsFromDestructuredProps: Record<string, Node> = {}

    // If this formal parameter has destructuring,
    // record these destructured names in `propsDestructuredNames`.
    if (isObjectPattern(propsFormalParam)) {
      for (const property of propsFormalParam.properties) {
        if (isRestElement(property)) {
          const restProp = property.argument as Identifier
          vineCompFnCtx.propsDestructuredNames[restProp.name] = {
            node: restProp,
            isRest: true,
          }
        }
        else if (isObjectProperty(property)) {
          const propItemKey = property.key as (Identifier | StringLiteral)
          const propItemName = (
            isIdentifier(propItemKey)
              ? propItemKey.name
              : propItemKey.value
          )
          const data: VineDestructuredProp = {
            node: propItemKey,
            isRest: false,
          }
          if (isIdentifier(property.value) && property.value.name !== propItemName) {
            data.alias = property.value.name
          }
          else if (isAssignmentPattern(property.value)) {
            data.default = property.value.right
            defaultsFromDestructuredProps[propItemName] = property.value.right
            // Check if there is an alias in the assignment pattern's left side
            if (isIdentifier(property.value.left) && property.value.left.name !== propItemName) {
              data.alias = property.value.left.name
            }
          }

          // Mark as `SETUP_REF` instead of `PROPS_ALIASED` because we destructure
          // from our customized `props` which may come from `useDefaults`.
          vineCompFnCtx.bindings[propItemName] = VineBindingTypes.SETUP_REF
          vineCompFnCtx.propsDestructuredNames[propItemName] = data
        }
      }
    }
    else {
      vineCompFnCtx.propsAlias = propsFormalParam.name
    }

    const propsTypeAnnotation = propsFormalParam.typeAnnotation
    if (!isTSTypeAnnotation(propsTypeAnnotation)) {
      return
    }

    const { typeAnnotation } = propsTypeAnnotation
    vineCompFnCtx.propsFormalParamType = typeAnnotation

    const isTypeLiteralProps = isTSTypeLiteral(typeAnnotation)
    const isContainsGenericTypeParams = (fnItselfNode.typeParameters as TSTypeParameterDeclaration | Nil)
      ? (fnItselfNode.typeParameters as TSTypeParameterDeclaration).params.length > 0
      : false
    const isTsMorphDisabled = vineCompilerHooks.getCompilerCtx().options.tsMorphOptions?.disabled
    let tsMorphAnalyzedPropsInfo: Record<string, VinePropMeta> | undefined
    let tsMorphCache: TsMorphCache | undefined

    // Attempt zero-ts-morph static AST fast-path for simple same-file interface/type props
    const staticTypeRefMembers = (
      !isTypeLiteralProps && !isContainsGenericTypeParams
        ? resolveStaticSameFileProps(vineFileCtx, typeAnnotation)
        : undefined
    )

    if (!isTypeLiteralProps || isContainsGenericTypeParams) {
      vineCompFnCtx.propsDefinitionBy = VinePropsDefinitionBy.typeReference
    }

    // Initialize ts-morph only when static fast-paths cannot resolve props
    // or when the component has generic type parameters.
    if ((!isTypeLiteralProps && !staticTypeRefMembers) || isContainsGenericTypeParams) {
      tsMorphCache = getTsMorph(vineCompilerHooks)
      if (tsMorphCache) {
        tsMorphAnalyzedPropsInfo = resolveVineCompFnProps({
          tsMorphCache,
          vineCompFnCtx,
          defaultsFromDestructuredProps,
        })
      }
    }

    // 1. Fast-path for explicit type literal
    if (isTypeLiteralProps) {
      (typeAnnotation.members as TSPropertySignature[])?.forEach((member) => {
        if (
          (!isIdentifier(member.key) && !isStringLiteral(member.key))
          || !member.typeAnnotation
        ) {
          return
        }
        const propName = (
          isIdentifier(member.key)
            ? member.key.name
            : member.key.value
        )
        const propType = vineFileCtx.getAstNodeContent(member.typeAnnotation.typeAnnotation)
        const staticAnalysis = analyzeStaticPropType(member.typeAnnotation.typeAnnotation)
        const isMaybeBool = (
          staticAnalysis.canResolveStatically
            ? staticAnalysis.isMaybeBool
            : isBasicBoolTypeNames(propType)
        ) || Boolean(tsMorphAnalyzedPropsInfo?.[propName]?.isMaybeBool)
        applyPropSignatureToCtx({
          vineFileCtx,
          vineCompFnCtx,
          member,
          key: member.key,
          isMaybeBool,
          defaultsFromDestructuredProps,
        })
      })
    }
    // 2. Fast-path for simple same-file interface/type alias props
    else if (staticTypeRefMembers) {
      for (const { member, key, isMaybeBool } of staticTypeRefMembers) {
        applyPropSignatureToCtx({
          vineFileCtx,
          vineCompFnCtx,
          member,
          key,
          isMaybeBool,
          defaultsFromDestructuredProps,
        })
      }
    }
    // 3. Use ts-morph to analyze complex props
    else if (tsMorphCache && tsMorphAnalyzedPropsInfo) {
      vineCompFnCtx.props = tsMorphAnalyzedPropsInfo
    }
    // Missing props info is unexpected when ts-morph is enabled
    else if (!isTsMorphDisabled) {
      vineCompilerHooks.onError(
        vineErr({ vineFileCtx, vineCompFnCtx }, {
          msg: `Failed to analyze props type info of '${vineCompFnCtx.fnName}'`,
          location: getNodeLocation(vineFileCtx, vineCompFnCtx.fnItselfNode),
        }),
      )
    }
  }
  else if (formalParams.length === 0) {
    vineCompFnCtx.propsDefinitionBy = VinePropsDefinitionBy.macro

    // No formal parameters, analyze props by macro calls
    const vinePropRecords = compFnCollection?.vinePropCalls ?? []

    for (const record of vinePropRecords) {
      const { node: macroCall, calleeName, parentVarDecl, parentVarDeclarator } = record
      if (!parentVarDeclarator || !isIdentifier(parentVarDeclarator.id)) {
        continue
      }
      const propVarIdentifier = parentVarDeclarator.id
      const jsDocComments = parentVarDecl
        ? getLeadingBlockComments(
            vineFileCtx.root.comments,
            vineFileCtx.originCode,
            parentVarDecl.start,
          )
        : []

      // Collect prop's information
      const propName = propVarIdentifier.name
      const macroCalleeName = calleeName as VINE_MACRO_NAMES
      const propMeta: VinePropMeta = {
        isFromMacroDefine: true,
        isRequired: macroCalleeName !== 'vineProp.optional',
        isMaybeBool: false,
        typeAnnotationRaw: 'any',
        macroDeclaredIdentifier: propVarIdentifier,
        jsDocComments,
      }
      vineCompFnCtx.props[propName] = propMeta
      vineCompFnCtx.bindings[propName] = VineBindingTypes.SETUP_REF
      vineCompFnCtx.macrosInfoForVolar.push({
        macroCall,
        macroType: 'vineProp',
        macroMeta: propMeta,
      })

      const tsMorphCache = getTsMorph(vineCompilerHooks)

      if (macroCalleeName === 'vineProp.withDefault') {
        // In `vineProp.withDefault`, type info comes from inference on the default value.
        // TypeScript will report if missing, but the AST is not guaranteed to have one.
        propMeta.default = macroCall.arguments[0]
        if (!propMeta.default) {
          continue
        }

        propMeta.validator = macroCall.arguments[1]
        propMeta.isMaybeBool = (
          tsMorphCache
            ? checkForBoolean({
                propName,
                tsMorphCache,
                vineCompilerHooks,
                vineCompFnCtx,
                babelNode: propMeta.default,
              })
            : isBooleanLiteral(propMeta.default)
        )
        propMeta.isRequired = false // Prop with default value is optional

        const inferredType = tryInferExpressionTSType(propMeta.default)
        propMeta.typeAnnotationRaw = inferredType
      }
      else {
        propMeta.validator = macroCall.arguments[0]
      }

      // Take explicit type annotation as higher priority
      const macroCallTypeParamNode = getVinePropCallTypeParams(macroCall)
      if (macroCallTypeParamNode) {
        const macroCallTypeParam = vineFileCtx.getAstNodeContent(macroCallTypeParamNode)

        propMeta.isMaybeBool = (
          tsMorphCache
            ? checkForBoolean({
                propName,
                tsMorphCache,
                vineCompilerHooks,
                vineCompFnCtx,
                babelNode: macroCallTypeParamNode,
              })
            : macroCallTypeParam === 'boolean'
        )
        propMeta.typeAnnotationRaw = macroCallTypeParam
      }
    }
  }
}

export const analyzeVineValidators: InternalAnalyzeRunner = (
  { vineCompilerHooks, vineCompFnCtx, vineFileCtx, compFnCollection },
) => {
  const vineValidatorsMacroCall = compFnCollection?.countingMacros.vineValidators[0]?.node
  if (
    !vineValidatorsMacroCall
    || !vineValidatorsMacroCall.arguments[0]
    || !isObjectExpression(vineValidatorsMacroCall.arguments[0])
  ) {
    return
  }

  if (vineCompFnCtx.propsDefinitionBy === VinePropsDefinitionBy.macro) {
    vineCompilerHooks.onError(
      vineErr({ vineFileCtx, vineCompFnCtx }, {
        msg: 'vineValidators macro call can only be used when props are defined by annotation',
        location: getNodeLocation(vineFileCtx, vineCompFnCtx.fnItselfNode),
      }),
    )
    return
  }

  // Extract the validators from the only argument
  const validators = vineValidatorsMacroCall.arguments[0]
  for (const validatorDef of validators.properties) {
    if (isObjectProperty(validatorDef)) {
      const { key, value } = validatorDef

      if (!isStringLiteral(key) && !isIdentifier(key))
        continue
      if (!isFunctionNode(value))
        continue

      const propName = (isStringLiteral(key)) ? key.value : key.name
      const validatorFn = value
      const propsDef = vineCompFnCtx.props[propName]
      if (!propsDef)
        continue

      propsDef.validator = validatorFn
    }
    else if (isObjectMethod(validatorDef)) {
      vineCompilerHooks.onError(
        vineErr({ vineFileCtx, vineCompFnCtx }, {
          msg: 'Please use function expression to define validator instead of an object method',
          location: getNodeLocation(vineFileCtx, validatorDef),
        }),
      )
    }
  }

  vineCompFnCtx.macrosInfoForVolar.push({
    macroType: 'vineValidators',
    macroCall: vineValidatorsMacroCall,
  })
}
