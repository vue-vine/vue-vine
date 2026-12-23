import type { NamedImportSpecifierMeta } from '../../template/compose'
import type { VineCompFnCtx } from '../../types'
import type { TransformContext } from './types'
import {
  CSS_VARS_HELPER,
  DEFINE_COMPONENT_HELPER,
  DEFINE_CUSTOM_ELEMENT_HELPER,
  DEFINE_VAPOR_COMPONENT_HELPER,
  UN_REF_HELPER,
  USE_SLOT_HELPER,
} from '../../constants'
import { sortStyleImport } from '../../style/order'
import { showIf } from '../../utils'

export function createVueImportsSpecs(
  transformCtx: TransformContext,
  vineCompFnCtx: VineCompFnCtx,
): Map<string, string> {
  const { inline, mergedImportsMap } = transformCtx

  // Add `defineComponent` helper function import specifier
  let vueImportsMeta = mergedImportsMap.get('vue')
  if (!vueImportsMeta) {
    vueImportsMeta = {
      type: 'namedSpecifier',
      specs: new Map(),
    } as NamedImportSpecifierMeta
    mergedImportsMap.set('vue', vueImportsMeta)
  }
  const vueImportsSpecs = (vueImportsMeta as NamedImportSpecifierMeta).specs
  if (!vueImportsSpecs.has(DEFINE_COMPONENT_HELPER)) {
    vueImportsSpecs.set(DEFINE_COMPONENT_HELPER, `_${DEFINE_COMPONENT_HELPER}`)
  }
  if (vineCompFnCtx.isCustomElement && !vueImportsSpecs.has(DEFINE_CUSTOM_ELEMENT_HELPER)) {
    vueImportsSpecs.set(DEFINE_CUSTOM_ELEMENT_HELPER, `_${DEFINE_CUSTOM_ELEMENT_HELPER}`)
  }
  if (vineCompFnCtx.isVapor && !vueImportsSpecs.has(DEFINE_VAPOR_COMPONENT_HELPER)) {
    vueImportsSpecs.set(DEFINE_VAPOR_COMPONENT_HELPER, `_${DEFINE_VAPOR_COMPONENT_HELPER}`)
  }
  // Add useCssVars
  if (!vueImportsSpecs.has(CSS_VARS_HELPER) && vineCompFnCtx.cssBindings) {
    vueImportsSpecs.set(CSS_VARS_HELPER, `_${CSS_VARS_HELPER}`)
    if (inline) {
      vueImportsSpecs.set(UN_REF_HELPER, `_${UN_REF_HELPER}`)
    }
  }
  // Add useSlots
  if (Object.entries(vineCompFnCtx.slots).length > 0) {
    vueImportsSpecs.set(USE_SLOT_HELPER, `_${USE_SLOT_HELPER}`)
  }

  return vueImportsSpecs
}

export function generateStyleImports(
  transformCtx: TransformContext,
): void {
  const { vineFileCtx, compilerHooks } = transformCtx
  // Traverse file context's `styleDefine`, and generate import statements
  // ordered by their import relationship.
  const styleImportStmts = sortStyleImport(vineFileCtx, compilerHooks.getCompilerCtx())
  const ms = transformCtx.vineFileCtx.fileMagicCode

  // Prepend all style import statements
  ms.prepend(`\n${styleImportStmts.join('\n')}\n`)
}

export function generateAllImports(
  transformCtx: TransformContext,
): void {
  const { mergedImportsMap } = transformCtx
  const ms = transformCtx.vineFileCtx.fileMagicCode

  // Prepend all imports
  for (const [importSource, importMeta] of mergedImportsMap) {
    if (importMeta.type === 'namedSpecifier') {
      const { specs } = importMeta
      const specifiers = [...specs.entries()]
      const importStmt = `import { ${
        specifiers.map(
          ([specifier, alias]) => `${specifier}${showIf(Boolean(alias), ` as ${alias}`)}`,
        ).join(', ')
      } } from '${importSource}';\n`
      ms.prepend(importStmt)
    }
    else if (importMeta.type === 'defaultSpecifier') {
      const importStmt = `import ${importMeta.localName} from '${importSource}';\n`
      ms.prepend(importStmt)
    }
    else if (importMeta.type === 'namespaceSpecifier') {
      const importStmt = `import * as ${importMeta.localName} from '${importSource}';\n`
      ms.prepend(importStmt)
    }
  }
}
