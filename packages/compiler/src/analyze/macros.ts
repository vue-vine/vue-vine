import type {
  CallExpression,
  Identifier,
  Node,
  StringLiteral,
  TSFunctionType,
  TSPropertySignature,
  TSType,
  TSTypeAnnotation,
  TSTypeLiteral,
} from '../ast'
import type { BaseCountingMacroName } from '../ast-collect'
import type { MacrosInfoForVolar, Nil } from '../types'
import type { InternalAnalyzeCtx, InternalAnalyzeRunner } from './types'
import {
  getTSTypeLiteralPropertySignatureName,
  isArrayExpression,
  isArrayPattern,
  isIdentifier,
  isStringLiteral,
  isTSMethodSignature,
  isTSPropertySignature,
  isTSTypeLiteral,
} from '../ast'
import { DEFAULT_MODEL_MODIFIERS_NAME, VineBindingTypes } from '../constants'

function storeTheOnlyMacroCallArg(
  macroName: BaseCountingMacroName,
  callback: (analyzeCtx: InternalAnalyzeCtx, macroCall: CallExpression, macroCallArg: Node) => void,
): InternalAnalyzeRunner {
  return (analyzeCtx) => {
    const macroCall = analyzeCtx.compFnCollection?.countingMacros[macroName]?.[0]?.node
    if (!macroCall) {
      return
    }
    const macroCallArg = macroCall.arguments[0]
    if (!macroCallArg) {
      return
    }
    callback(analyzeCtx, macroCall, macroCallArg)
  }
}

export const analyzeVineExpose: InternalAnalyzeRunner = storeTheOnlyMacroCallArg(
  'vineExpose',
  ({ vineCompFnCtx }, macroCall, macroCallArg) => {
    vineCompFnCtx.expose = {
      macroCall,
      paramObj: macroCallArg,
    }
    vineCompFnCtx.macrosInfoForVolar.push({
      macroCall,
      macroType: 'vineExpose',
    })
  },
)

export const analyzeVineOptions: InternalAnalyzeRunner = storeTheOnlyMacroCallArg(
  'vineOptions',
  ({ vineCompFnCtx }, _, macroCallArg) => {
    vineCompFnCtx.options = macroCallArg
  },
)

export const analyzeVineEmits: InternalAnalyzeRunner = (
  analyzeCtx,
) => {
  const { vineCompFnCtx, compFnCollection } = analyzeCtx
  const emitsRecord = compFnCollection?.countingMacros.vineEmits[0]
  if (!emitsRecord) {
    return
  }
  const vineEmitsMacroCall = emitsRecord.node
  const parentVarDecl = emitsRecord.parentVarDeclarator

  vineCompFnCtx.macrosInfoForVolar.push({
    macroType: 'vineEmits',
    macroCall: vineEmitsMacroCall,
  })
  const typeParam = vineEmitsMacroCall.typeArguments?.params[0]
  const callArg = vineEmitsMacroCall.arguments[0]

  if (typeParam && isTSTypeLiteral(typeParam)) {
    vineCompFnCtx.emitsTypeParam = typeParam

    // Save all property names of the typeParam (guaranteed to be a TSTypeLiteral
    // with TSPropertySignature members) into `vineCompFnCtx.emits`.
    const emitsTypeLiteralProps = (typeParam as TSTypeLiteral).members as TSPropertySignature[]
    emitsTypeLiteralProps.forEach((prop) => {
      const propName = getTSTypeLiteralPropertySignatureName(prop)
      vineCompFnCtx.emits.push(propName)
    })
  }
  else if (isArrayExpression(callArg)) {
    // Save all string elements of the array expression into `vineCompFnCtx.emits`.
    vineCompFnCtx.emitsDefinitionByNames = true
    callArg.elements.forEach((el) => {
      if (isStringLiteral(el)) {
        vineCompFnCtx.emits.push((el as StringLiteral).value)
      }
    })
  }

  // If `vineEmits` is inside a variable declaration, save the variable name as `emitsAlias`.
  if (parentVarDecl) {
    const emitsAlias = (parentVarDecl.id as Identifier).name
    vineCompFnCtx.emitsAlias = emitsAlias
    // Treat `vineEmits` as a `setup-const` binding
    vineCompFnCtx.bindings[emitsAlias] = VineBindingTypes.SETUP_CONST
  }
}

export const analyzeVineCustomElement: InternalAnalyzeRunner = (
  { vineCompFnCtx, compFnCollection },
) => {
  if (compFnCollection && compFnCollection.countingMacros.vineCustomElement.length > 0) {
    vineCompFnCtx.isCustomElement = true
  }
}

export const analyzeVineSlots: InternalAnalyzeRunner = (
  { vineCompFnCtx, compFnCollection },
) => {
  const slotsRecord = compFnCollection?.countingMacros.vineSlots[0]
  if (!slotsRecord) {
    return
  }

  const vineSlotsMacroCall = slotsRecord.node
  const parentVarDecl = slotsRecord.parentVarDeclarator

  vineCompFnCtx.macrosInfoForVolar.push({
    macroType: 'vineSlots',
    macroCall: vineSlotsMacroCall,
  })

  // Traverse `vineSlots` type parameter and save all property signatures' name and type annotation
  const typeParam = vineSlotsMacroCall.typeArguments?.params[0]
  if (!typeParam) {
    return
  }

  const slotsTypeLiteralProps = (typeParam as TSTypeLiteral).members
  for (const prop of slotsTypeLiteralProps) {
    if (isTSPropertySignature(prop) && isIdentifier(prop.key)) {
      const firstParam = (prop.typeAnnotation?.typeAnnotation as TSFunctionType | Nil)?.params?.[0]
      const fnFirstParamType = (
        firstParam && 'typeAnnotation' in firstParam
          ? (firstParam.typeAnnotation as TSTypeAnnotation | Nil)?.typeAnnotation
          : undefined
      ) as TSTypeLiteral | undefined

      if (fnFirstParamType) {
        vineCompFnCtx.slots[prop.key.name] = {
          props: fnFirstParamType,
        }
      }
    }
    else if (isTSMethodSignature(prop) && isIdentifier(prop.key)) {
      const firstParam = prop.params[0]
      const fnFirstParamType = (
        firstParam && 'typeAnnotation' in firstParam
          ? (firstParam.typeAnnotation as TSTypeAnnotation | Nil)?.typeAnnotation
          : undefined
      ) as TSTypeLiteral | undefined

      if (fnFirstParamType) {
        vineCompFnCtx.slots[prop.key.name] = {
          props: fnFirstParamType,
        }
      }
    }
  }

  // Record slots alias when assigned to an identifier
  if (parentVarDecl && isIdentifier(parentVarDecl.id)) {
    vineCompFnCtx.slotsAlias = parentVarDecl.id.name
  }
}

export const analyzeVineModel: InternalAnalyzeRunner = (
  { vineCompFnCtx, compFnCollection },
) => {
  const vineModelRecords = compFnCollection?.vineModelCalls ?? []

  // Traverse all `vineModel` macro calls
  for (const { node: macroCall, parentVarDeclarator: parentVarDecl } of vineModelRecords) {
    if (!parentVarDecl) {
      continue
    }

    // Extract varName and modifiersVarName from declaration
    let varName: string | undefined
    let modifiersVarName: string | undefined

    // Support Identifier: `const value = vineModel()`
    if (isIdentifier(parentVarDecl.id)) {
      varName = parentVarDecl.id.name
    }
    // Support ArrayPattern: `const [value, modifiers] = vineModel()`
    else if (isArrayPattern(parentVarDecl.id)) {
      const elements = parentVarDecl.id.elements
      const firstElement = elements[0]
      const secondElement = elements[1]

      if (firstElement && isIdentifier(firstElement)) {
        varName = firstElement.name
      }
      if (secondElement && isIdentifier(secondElement)) {
        modifiersVarName = secondElement.name
      }
    }

    if (!varName) {
      continue
    }

    const typeParameter = macroCall.typeArguments?.params[0] as TSType | undefined
    const modifiersTypeParameter = macroCall.typeArguments?.params[1] as TSType | undefined

    // No arguments:
    // - model name defaults to 'modelValue'
    // - model modifiers name defaults to 'modelModifiers'
    // - model options is null
    if (!macroCall.arguments.length) {
      vineCompFnCtx.vineModels.modelValue = {
        varName,
        modifiersVarName,
        modelModifiersName: DEFAULT_MODEL_MODIFIERS_NAME,
        modelOptions: null,
        typeParameter,
        modifiersTypeParameter,
      }
      continue
    }

    // Single argument:
    else if (macroCall.arguments.length === 1) {
      // String literal: model name with default modifiers name and null options
      if (isStringLiteral(macroCall.arguments[0])) {
        const modelNameAstNode = macroCall.arguments[0]
        const modelName = macroCall.arguments[0].value
        vineCompFnCtx.vineModels[modelName] = {
          varName,
          modifiersVarName,
          modelModifiersName: `${modelName}Modifiers`,
          modelOptions: null,
          typeParameter,
          modifiersTypeParameter,
          modelNameAstNode,
        }
      }
      // Object literal: default 'modelValue' name with the provided model options
      else {
        vineCompFnCtx.vineModels.modelValue = {
          varName,
          modifiersVarName,
          modelModifiersName: DEFAULT_MODEL_MODIFIERS_NAME,
          modelOptions: macroCall.arguments[0],
          typeParameter,
          modifiersTypeParameter,
        }
      }
    }

    // Two arguments: first is model name, second is model options
    else {
      const modelName = (macroCall.arguments[0] as StringLiteral).value
      vineCompFnCtx.vineModels[modelName] = {
        varName,
        modifiersVarName,
        modelModifiersName: `${modelName}Modifiers`,
        modelOptions: macroCall.arguments[1],
        typeParameter,
        modifiersTypeParameter,
      }
    }
  }

  // All `vineModel` definitions are treated as `setup-ref` bindings
  for (const [modelName, modelDef] of Object.entries(vineCompFnCtx.vineModels)) {
    vineCompFnCtx.bindings[modelName] = VineBindingTypes.PROPS
    // If `varName` equals `modelName`, override it to `setup-ref`
    vineCompFnCtx.bindings[modelDef.varName] = VineBindingTypes.SETUP_REF
    // Register `modifiersVarName` as a `setup-ref` binding when present
    if (modelDef.modifiersVarName) {
      vineCompFnCtx.bindings[modelDef.modifiersVarName] = VineBindingTypes.SETUP_REF
    }
  }
}

export const analyzeUseTemplateRef: InternalAnalyzeRunner = (
  { vineCompFnCtx, compFnCollection },
) => {
  const useTemplateRefMacroCalls = compFnCollection?.useTemplateRefCalls ?? []
  if (!useTemplateRefMacroCalls.length) {
    return
  }
  vineCompFnCtx.macrosInfoForVolar.push(
    ...useTemplateRefMacroCalls.map((useTemplateRefCall): MacrosInfoForVolar => ({
      macroType: 'useTemplateRef',
      macroCall: useTemplateRefCall,
    })),
  )
}
