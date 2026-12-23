import type { SingleFnCompTransformCtx, TransformContext } from './types'
import { fineAllExplicitExports } from '../../babel-helpers/ast'
import {
  DEFINE_COMPONENT_HELPER,
  DEFINE_CUSTOM_ELEMENT_HELPER,
  DEFINE_VAPOR_COMPONENT_HELPER,
} from '../../constants'

export function generateVineFactory(
  transformCtx: TransformContext,
  fnTransformCtx: SingleFnCompTransformCtx,
): void {
  const {
    inline,
    ssr,
    vineFileCtx,
    compilerHooks,
    templateComposer: {
      generatedPreambleStmts,
      templateCompileResults,
    },
  } = transformCtx
  const { vineCompFnCtx, firstStmt, lastStmt } = fnTransformCtx
  const ms = transformCtx.vineFileCtx.fileMagicCode
  const isDev = compilerHooks.getCompilerCtx().options.envMode !== 'production'

  // Get all explicitly declared exports in exportNamedDeclarations
  const explicitExports = fineAllExplicitExports(vineFileCtx.exportNamedDeclarations)

  // Export all component functions by default because HMR context requires it.
  // For export default anonymous functions, use a temporary variable name.
  const isExportDefaultAnonymous = vineCompFnCtx.isExportDefault && (vineCompFnCtx.fnName === 'default' || vineCompFnCtx.fnName === '')
  const tempVarName = isExportDefaultAnonymous ? '__VineCompDefault' : vineCompFnCtx.fnName

  ms.prependLeft(firstStmt.start!, `${
    explicitExports.includes(vineCompFnCtx.fnName) || isExportDefaultAnonymous
      ? ''
      : 'export'
  } const ${
    tempVarName
  } = (() => {\n${
    // Prepend all generated preamble statements
    generatedPreambleStmts
      .get(vineCompFnCtx)
      ?.join('\n') ?? ''
  }\n`)

  ms.appendRight(lastStmt.end!, `\n${
    inline
      ? ''
      // In non-inline mode, attach the render function to the component object.
      : `${
        templateCompileResults.get(vineCompFnCtx) ?? ''
      }\n__vine.${ssr ? 'ssrRender' : 'render'} = ${ssr ? '__sfc_ssr_render' : '__sfc_render'}`
  }\n`)

  // Add special tag for Vine component
  ms.appendRight(lastStmt.end!, `__vine.__vue_vine = true;\n`)

  if (vineFileCtx.styleDefine[vineCompFnCtx.scopeId]) {
    ms.appendRight(lastStmt.end!, `__vine.__scopeId = 'data-v-${vineCompFnCtx.scopeId}';\n`)
  }

  if (isDev) {
    ms.appendRight(lastStmt.end!, `__vine.__hmrId = '${vineCompFnCtx.scopeId}';\n`)
  }

  // Handle Web Component styles
  if (vineCompFnCtx.isCustomElement) {
    const compStyle = `__${vineCompFnCtx.fnName.toLowerCase()}_styles`
    ms.appendRight(lastStmt.end!, `__vine.styles = [${
      `typeof ${compStyle} === 'undefined' ? null : ${compStyle}`
    }].filter(Boolean);\n`)
  }

  ms.appendRight(lastStmt.end!, `\nreturn ${
    vineCompFnCtx.isCustomElement
      ? `_${DEFINE_CUSTOM_ELEMENT_HELPER}(__vine)`
      : '__vine'
  }\n})();`)

  // Record component function for HMR.
  // For Vite, createRecord is called here (Vite's file-level HMR only handles accept).
  // For Rspack, createRecord is called in file-level HMR code (runtime adapter).
  const adapter = compilerHooks.getCompilerCtx().options.runtimeAdapter
  if (isDev && (!adapter || adapter.name === 'vite')) {
    ms.append(
      `\n\ntypeof __VUE_HMR_RUNTIME__ !== "undefined" && __VUE_HMR_RUNTIME__.createRecord(${tempVarName}.__hmrId, ${tempVarName});\n`,
    )
  }

  if (vineCompFnCtx.isExportDefault) {
    ms.append(
      `\n\nexport default ${tempVarName};\n\n`,
    )
  }
}

export function generateDefineComponentWrapper(
  transformCtx: TransformContext,
  fnTransformCtx: SingleFnCompTransformCtx,
): void {
  const { firstStmt, lastStmt, vineCompFnCtx } = fnTransformCtx
  const ms = transformCtx.vineFileCtx.fileMagicCode

  ms.prependLeft(firstStmt.start!, `const __vine = _${
    vineCompFnCtx.isVapor
      ? DEFINE_VAPOR_COMPONENT_HELPER
      : DEFINE_COMPONENT_HELPER
  }({\n`)
  ms.appendRight(lastStmt.end!, '\n})')
}

export function generateBasicComponentOptions(
  transformCtx: TransformContext,
  fnTransformCtx: SingleFnCompTransformCtx,
): void {
  const { vineCompFnCtx, firstStmt } = fnTransformCtx
  const ms = transformCtx.vineFileCtx.fileMagicCode

  const componentName = vineCompFnCtx.fnName === 'default' || vineCompFnCtx.fnName === ''
    ? '__VineCompDefault'
    : vineCompFnCtx.fnName

  const basicOptionsFields = `${vineCompFnCtx.options
    ? `...${ms.original.slice(
      vineCompFnCtx.options.start!,
      vineCompFnCtx.options.end!,
    )},`
    : `name: '${componentName}',`
  }\n`

  ms.prependLeft(firstStmt.start!, basicOptionsFields)
}

export function generateEmitsOptions(
  transformCtx: TransformContext,
  fnTransformCtx: SingleFnCompTransformCtx,
): void {
  const { vineCompFnCtx, firstStmt } = fnTransformCtx
  const ms = transformCtx.vineFileCtx.fileMagicCode

  const emitsKeys = [
    ...vineCompFnCtx.emits.map(emit => `'${emit}'`),
    ...Object.keys(vineCompFnCtx.vineModels).map(modelName => `'update:${modelName}'`),
  ]

  const emitsOptionsFields = `${emitsKeys.length > 0
    ? `emits: [${
      emitsKeys.join(', ')
    }],`
    : '/* No emits */'
  }\n`

  ms.prependLeft(firstStmt.start!, emitsOptionsFields)
}
