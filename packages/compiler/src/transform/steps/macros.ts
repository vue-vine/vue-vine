import type { SingleFnCompTransformCtx, TransformContext } from './types'
import { USE_MODEL_HELPER, USE_SLOT_HELPER } from '../../constants'
import { registerImport } from '../utils'
import { MODEL_ACCESSORS } from './types'

export function generateVineSlots(
  transformCtx: TransformContext,
  fnTransformCtx: SingleFnCompTransformCtx,
): void {
  const { vineCompFnCtx, firstStmt } = fnTransformCtx
  const ms = transformCtx.vineFileCtx.fileMagicCode

  // Code generation for vineSlots
  if (Object.entries(vineCompFnCtx.slots).length > 0) {
    ms.prependLeft(
      firstStmt.start!,
      `const ${vineCompFnCtx.slotsAlias} = _${USE_SLOT_HELPER}();\n`,
    )
  }
}

export function generateVineModel(
  transformCtx: TransformContext,
  fnTransformCtx: SingleFnCompTransformCtx,
): void {
  const { mergedImportsMap } = transformCtx
  const { vineCompFnCtx, firstStmt } = fnTransformCtx
  const ms = transformCtx.vineFileCtx.fileMagicCode
  const modelEntries = Object.entries(vineCompFnCtx.vineModels)

  // Code generation for vineModel
  if (modelEntries.length > 0) {
    registerImport(
      mergedImportsMap,
      'vue',
      USE_MODEL_HELPER,
      `_${USE_MODEL_HELPER}`,
    )

    const modelCodeGen: string[] = []

    for (const [modelName, modelDef] of modelEntries) {
      const { varName, modifiersVarName, modelOptions } = modelDef
      let optionCode: string | undefined
      if (modelOptions) {
        if (modelOptions.type === 'ObjectExpression') {
          const filteredProps = modelOptions.properties.filter((prop) => {
            if (prop.type === 'ObjectProperty' || prop.type === 'ObjectMethod') {
              if (prop.key.type === 'Identifier') {
                return MODEL_ACCESSORS.includes(prop.key.name)
              }
              if (prop.key.type === 'StringLiteral') {
                return MODEL_ACCESSORS.includes(prop.key.value)
              }
            }
            return true
          })

          const codeSegments = filteredProps.map(prop => ms.original.slice(prop.start!, prop.end!))
          optionCode = codeSegments.length > 0 ? `{ ${codeSegments.join(', ')} }` : undefined
        }

        // SpreadElement or Identifier
        else {
          optionCode = ms.original.slice(
            modelOptions.start!,
            modelOptions.end!,
          )
        }
      }

      // Generate code based on whether modifiers are destructured
      // - With modifiers: `const [varName, modifiersVarName] = _useModel(...)`
      // - Without modifiers: `const varName = _useModel(...)`
      const useModelCall = `_${USE_MODEL_HELPER}(__props, '${modelName}'${
        optionCode ? `, ${optionCode}` : ''
      })`

      if (modifiersVarName) {
        modelCodeGen.push(`const [${varName}, ${modifiersVarName}] = ${useModelCall}`)
      }
      else {
        modelCodeGen.push(`const ${varName} = ${useModelCall}`)
      }
    }

    const modelCodeGenStr = `\n${modelCodeGen.join('\n')}\n`

    ms.prependLeft(
      firstStmt.start!,
      modelCodeGenStr,
    )
  }
}

export function generateVineExpose(
  transformCtx: TransformContext,
  fnTransformCtx: SingleFnCompTransformCtx,
): void {
  const { vineCompFnCtx, firstStmt, lastStmt } = fnTransformCtx
  const ms = transformCtx.vineFileCtx.fileMagicCode

  // vineExpose
  if (vineCompFnCtx.expose) {
    const { paramObj } = vineCompFnCtx.expose
    ms.appendRight(
      lastStmt.end!,
      `\n__expose(${
        ms.original.slice(
          paramObj.start!,
          paramObj.end!,
        )
      });\n`,
    )
  }
  else {
    ms.prependLeft(
      firstStmt.start!,
      '\n__expose();\n',
    )
  }
}
