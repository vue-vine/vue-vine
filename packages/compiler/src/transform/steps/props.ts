import type { SingleFnCompTransformCtx, TransformContext } from './types'
import {
  CREATE_PROPS_REST_PROXY_HELPER,
  TO_REFS_HELPER,
  USE_DEFAULTS_HELPER,
} from '../../constants'
import { filterJoin, showIf } from '../../utils'
import { registerImport } from '../utils'
import { IDENT_RE, MODEL_ACCESSORS } from './types'

export function generateVinePropToRefs(
  transformCtx: TransformContext,
  fnTransformCtx: SingleFnCompTransformCtx,
): void {
  const { vineCompFnCtx, firstStmt } = fnTransformCtx
  const { mergedImportsMap } = transformCtx
  const ms = transformCtx.vineFileCtx.fileMagicCode

  // If there's any prop that is from macro define,
  // we need to import `toRefs`
  if (
    Object
      .values(vineCompFnCtx.props)
      .some(meta => Boolean(meta.isFromMacroDefine))
  ) {
    registerImport(
      mergedImportsMap,
      'vue',
      TO_REFS_HELPER,
      `_${TO_REFS_HELPER}`,
    )
    const propsFromMacro = Object.entries(vineCompFnCtx.props)
      .filter(([_, meta]) => Boolean(meta.isFromMacroDefine))
      .map(([propName, _]) => IDENT_RE.test(propName) ? propName : `'${propName}'`)
    ms.prependLeft(
      firstStmt.start!,
      `const { ${propsFromMacro.join(', ')} } = _toRefs(${vineCompFnCtx.propsAlias});\n`,
    )
  }
}

export function generatePropsRestProxy(
  transformCtx: TransformContext,
  fnTransformCtx: SingleFnCompTransformCtx,
): void {
  const { vineCompFnCtx, firstStmt, vueImportsSpecs } = fnTransformCtx
  const ms = transformCtx.vineFileCtx.fileMagicCode

  // Add createPropsRestProxy
  const propsRestEntry = Object.entries(vineCompFnCtx.propsDestructuredNames).find(([_, propMeta]) => propMeta.isRest)
  if (propsRestEntry) {
    vueImportsSpecs.set(CREATE_PROPS_REST_PROXY_HELPER, `_${CREATE_PROPS_REST_PROXY_HELPER}`)
    const [propName] = propsRestEntry
    ms.prependLeft(
      firstStmt.start!,
      `const ${propName} = _${CREATE_PROPS_REST_PROXY_HELPER}(__props, [${
        Object.entries(vineCompFnCtx.propsDestructuredNames)
          .filter(([_, propMeta]) => !propMeta.isRest)
          .map(([name]) => `'${name}'`)
          .join(', ')
      }]);\n`,
    )
  }
}

export function generatePropsDeclaration(
  transformCtx: TransformContext,
  fnTransformCtx: SingleFnCompTransformCtx,
): void {
  const { mergedImportsMap } = transformCtx
  const { vineCompFnCtx, firstStmt } = fnTransformCtx
  const ms = transformCtx.vineFileCtx.fileMagicCode

  // Insert `useDefaults` helper function import specifier
  // and prepend `const propsAlias = useDefaults(...)` before the first statement.
  let propsDeclarationStmt = `const ${vineCompFnCtx.propsAlias} = __props;\n`
  if (
    fnTransformCtx.isNeedUseDefaults
    && !fnTransformCtx.isPrependedUseDefaults
  ) {
    fnTransformCtx.isPrependedUseDefaults = true
    registerImport(
      mergedImportsMap,
      'vue-vine',
      USE_DEFAULTS_HELPER,
      `_${USE_DEFAULTS_HELPER}`,
    )
    propsDeclarationStmt = `const ${vineCompFnCtx.propsAlias} = _${USE_DEFAULTS_HELPER}(__props, {\n${
      Object.entries(vineCompFnCtx.props)
        .filter(([_, propMeta]) => Boolean(propMeta.default))
        .map(([propName, propMeta]) => `  ${
          IDENT_RE.test(propName) ? propName : `'${propName}'`
        }: () => (${
          ms.original.slice(
            propMeta.default!.start!,
            propMeta.default!.end!,
          )
        })`)
        .join(',\n')
    }\n})\n`
  }
  ms.prependLeft(
    firstStmt.start!,
    propsDeclarationStmt,
  )
}

export function generatePropsOptions(
  transformCtx: TransformContext,
  fnTransformCtx: SingleFnCompTransformCtx,
): void {
  const { vineFileCtx } = transformCtx
  const { vineCompFnCtx, firstStmt } = fnTransformCtx
  const ms = transformCtx.vineFileCtx.fileMagicCode

  const segmentsFromProps = Object.entries(vineCompFnCtx.props).map(([propName, propMeta]) => {
    const metaFields = []
    if (propMeta.isRequired) {
      metaFields.push('required: true')
    }
    if (propMeta.isMaybeBool) {
      metaFields.push('type: Boolean')
      if (propMeta.default) {
        metaFields.push(`default: ${
          vineFileCtx.getAstNodeContent(propMeta.default)
        }`)
      }
    }
    if (propMeta.validator) {
      metaFields.push(`validator: ${
        vineFileCtx.originCode.slice(
          propMeta.validator.start!,
          propMeta.validator.end!,
        )
      }`)
    }
    return `${
      propMeta.nameNeedQuoted
        ? `'${propName}'`
        : propName
    }: { ${
      showIf(
        metaFields.some(Boolean),
        filterJoin(metaFields, ', '),
        '/* Simple prop */',
      )
    } },`
  })

  const segmentsFromVineModel = Object
    .entries(vineCompFnCtx.vineModels)
    .reduce<string[]>((segments, [modelName, modelDef]) => {
      const { modelModifiersName, modelOptions } = modelDef
      let propsCode = '{}'

      if (modelOptions) {
        if (modelOptions.type === 'ObjectExpression') {
          const normalProps = modelOptions.properties.filter((prop) => {
            if (prop.type === 'ObjectProperty' || prop.type === 'ObjectMethod') {
              if (prop.key.type === 'Identifier') {
                return !MODEL_ACCESSORS.includes(prop.key.name)
              }
              if (prop.key.type === 'StringLiteral') {
                return !MODEL_ACCESSORS.includes(prop.key.value)
              }
            }
            return true
          })

          if (normalProps.length > 0) {
            propsCode = `{ ${normalProps.map(p =>
              vineFileCtx.originCode.slice(p.start!, p.end!),
            ).join(', ')} }`
          }
        }

        // SpreadElement or Identifier
        else {
          propsCode = vineFileCtx.originCode.slice(
            modelOptions.start!,
            modelOptions.end!,
          )
        }
      }

      segments.push(`${modelName}: ${propsCode},`)
      segments.push(`${modelModifiersName}: {},`)

      return segments
    }, [])

  const propsOptions = [
    ...segmentsFromProps,
    ...segmentsFromVineModel,
  ]

  const propsOptionsFields = `${propsOptions.length > 0
    ? `props: {\n${
      propsOptions.join('\n')
    }\n},`
    : '/* No props */'
  }\n`

  ms.prependLeft(firstStmt.start!, propsOptionsFields)
}
