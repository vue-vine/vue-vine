import type { ExportNamedDeclaration, ImportDeclaration, Node } from '@babel/types'
import type { SimpleExpressionNode } from '@vue/compiler-core'
import type { VineCompFnCtx, VineCompilerHooks, VineFileCtx } from '../types'
import { isExportNamedDeclaration, isFunctionDeclaration, isIdentifier, isImportDeclaration, isImportDefaultSpecifier, isImportSpecifier } from '@babel/types'
import { babelParse } from '../babel-helpers/parse'
import { VineBindingTypes } from '../constants'
import { vineErr } from '../diagnostics'
import { appendToMapArray } from '../utils'
import { compileVineTemplate, createTemplateCompileOptions } from './compile'

export { compileVineTemplate, createTemplateCompileOptions } from './compile'

const RE_SETUP_FN_RETURN_SUFFIX = /, $/
const RE_PASCAL_CASE = /(?:^|-)(\w)/g
const RE_RESOLVE_COMPONENT = /=\s*_resolveComponent\(['"](.+?)['"]\)/g

function toPascalCase(str: string) {
  return str.replace(RE_PASCAL_CASE, (_, c: string) => c.toUpperCase())
}

interface DefaultImportSpecifierMeta { type: 'defaultSpecifier', localName: string }
interface NamespaceImportSpecifierMeta { type: 'namespaceSpecifier', localName: string }
export interface NamedImportSpecifierMeta { type: 'namedSpecifier', specs: Map<string, string> }
export type MergedImportsMap = Map<
  string,
  | DefaultImportSpecifierMeta
  | NamedImportSpecifierMeta
  | NamespaceImportSpecifierMeta
>

export interface TemplateCompileComposer {
  compileSetupFnReturns: (params: {
    vineFileCtx: VineFileCtx
    vineCompFnCtx: VineCompFnCtx
    mergedImportsMap: MergedImportsMap
  }) => string
  templateCompileResults: WeakMap<VineCompFnCtx, string>
  generatedPreambleStmts: WeakMap<VineCompFnCtx, string[]>
}

function saveImportSpecifier(
  mergedImportsMap: MergedImportsMap,
  importStmts: ImportDeclaration[],
) {
  for (const importStmt of importStmts) {
    const allImportSpecs = importStmt.specifiers
    const source = importStmt.source.value
    for (const spec of allImportSpecs) {
      if (isImportSpecifier(spec)) {
        const specName = (
          isIdentifier(spec.imported)
            ? spec.imported.name
            : spec.imported.value
        )
        const specAlias = (
          isIdentifier(spec.local)
            ? spec.local.name
            : specName
        )
        const specMeta = mergedImportsMap.get(source)
        if (!specMeta) {
          mergedImportsMap.set(
            source,
            {
              type: 'namedSpecifier',
              specs: new Map([[specName, specAlias]]),
            },
          )
        }
        else {
          (specMeta as NamedImportSpecifierMeta).specs.set(specName, specAlias)
        }
      }
      else if (isImportDefaultSpecifier(spec)) {
        mergedImportsMap.set(
          source,
          {
            type: 'defaultSpecifier',
            localName: spec.local.name,
          },
        )
      }
      else {
        mergedImportsMap.set(
          source,
          {
            type: 'namespaceSpecifier',
            localName: spec.local.name,
          },
        )
      }
    }
  }
}

function isExportRenderFnNode(node: Node, ssr = false): node is ExportNamedDeclaration {
  if (!isExportNamedDeclaration(node)) {
    return false
  }
  return (
    isFunctionDeclaration(node.declaration)
    && node.declaration.id?.name === (ssr ? 'ssrRender' : 'render')
  )
}

export function createSeparatedTemplateComposer(
  compilerHooks: VineCompilerHooks,
  ssr: boolean,
): TemplateCompileComposer {
  const templateCompileResults: WeakMap<VineCompFnCtx, string> = new WeakMap()
  const generatedPreambleStmts: WeakMap<VineCompFnCtx, string[]> = new WeakMap()

  return {
    templateCompileResults,
    generatedPreambleStmts,
    compileSetupFnReturns: ({
      vineFileCtx,
      vineCompFnCtx,
      mergedImportsMap,
    }) => {
      const compileResult = compileVineTemplate(
        vineCompFnCtx,
        compilerHooks,
        createTemplateCompileOptions(
          vineFileCtx,
          vineCompFnCtx,
          compilerHooks,
          false,
        ),
        {
          ssr,
          // Separate mode needs template's original AST,
          // avoid expressions in template to be compiled as '$setup.foo()'
          getParsedAst: true,
        },
      )
      if (!compileResult) {
        return ''
      }

      const { code, imports } = compileResult

      if (vineCompFnCtx.isVapor && imports) {
        for (const assetImport of imports) {
          mergedImportsMap.set(assetImport.path, {
            type: 'defaultSpecifier',
            localName: (assetImport.exp as SimpleExpressionNode).content,
          })
        }
      }

      const generatedCodeAst = babelParse(code)

      // Find all import statements and store specifiers
      saveImportSpecifier(
        mergedImportsMap,
        generatedCodeAst.program.body.filter(
          (stmt): stmt is ImportDeclaration => isImportDeclaration(stmt),
        ),
      )

      let exportRenderFnNode: Node | undefined
      for (const codeStmt of generatedCodeAst.program.body) {
        if (isImportDeclaration(codeStmt)) {
          // Skip import statements
          continue
        }
        else if (isExportRenderFnNode(codeStmt, ssr)) {
          exportRenderFnNode = codeStmt
          continue
        }
        appendToMapArray(
          generatedPreambleStmts,
          vineCompFnCtx,
          code.slice(
            codeStmt.start!,
            codeStmt.end!,
          ),
        )
      }

      if (!exportRenderFnNode) {
        compilerHooks.onError(vineErr({ vineFileCtx, vineCompFnCtx }, {
          msg: '[Vine Error] Cannot find export render function on template composing',
        }))
        return ''
      }
      templateCompileResults.set(
        vineCompFnCtx,
        postProcessForRenderCodegen(
          code.slice(
            exportRenderFnNode.start!,
            exportRenderFnNode.end!,
          ).replace(
            ssr ? 'export function ssrRender' : 'export function render',
            ssr ? 'function __sfc_ssr_render' : 'function __sfc_render',
          ),
        ),
      )

      // For separate mode, the setup function's return expression
      // combines all bindings from user imports and local declarations.
      const allBindings: Record<string, VineCompFnCtx['bindings'][string] | boolean> = { ...vineCompFnCtx.bindings }
      for (const key in vineFileCtx.userImports) {
        const isType = vineFileCtx.userImports[key].isType
        const isUsedInTemplate = vineFileCtx.userImports[key].isUsedInTemplate?.(vineCompFnCtx)

        if (isUsedInTemplate) {
          if (!isType)
            allBindings[key] = true
        }
        else {
          allBindings[key] = false
        }
      }

      let setupFnReturns = '{ '
      for (const key in allBindings) {
        if (
          allBindings[key] === false
          || (vineCompFnCtx.bindings[key] === VineBindingTypes.PROPS)
        ) {
          // Skip unused bindings
        }
        else if (
          allBindings[key] === true
          && vineFileCtx.userImports[key].source !== 'vue'
          && !vineFileCtx.userImports[key].source.endsWith('.vue')
        ) {
          // Generate getter for import bindings;
          // skip vue imports since they never change
          setupFnReturns += `get ${key}() { return ${key} }, `
        }
        else if (vineCompFnCtx.bindings[key] === VineBindingTypes.SETUP_LET) {
          // Local let binding, also add setter
          const setArg = key === 'v' ? '_v' : 'v'
          setupFnReturns += (
            `get ${key}() { return ${key} }, `
            + `set ${key}(${setArg}) { ${key} = ${setArg} }, `
          )
        }
        else {
          setupFnReturns += `${key}, `
        }
      }
      setupFnReturns = `${setupFnReturns.replace(RE_SETUP_FN_RETURN_SUFFIX, '')} }`
      return setupFnReturns
    },
  }
}

export function createInlineTemplateComposer(
  compilerHooks: VineCompilerHooks,
  ssr: boolean,
): TemplateCompileComposer {
  const templateCompileResults: WeakMap<VineCompFnCtx, string> = new WeakMap()
  const generatedPreambleStmts: WeakMap<VineCompFnCtx, string[]> = new WeakMap()

  return {
    templateCompileResults,
    generatedPreambleStmts,
    compileSetupFnReturns: ({
      vineFileCtx,
      vineCompFnCtx,
      mergedImportsMap,
    }) => {
      const compileResult = compileVineTemplate(
        vineCompFnCtx,
        compilerHooks,
        createTemplateCompileOptions(
          vineFileCtx,
          vineCompFnCtx,
          compilerHooks,
          true,
        ),
        { ssr },
      )
      if (!compileResult) {
        return ''
      }

      const { preamble, code } = compileResult

      const preambleAst = babelParse(preamble)
      // Find all import statements and store specifiers
      saveImportSpecifier(
        mergedImportsMap,
        preambleAst.program.body.filter(
          (stmt): stmt is ImportDeclaration => isImportDeclaration(stmt),
        ),
      )

      const preambleStmts = preambleAst.program.body.filter(
        stmt => !isImportDeclaration(stmt),
      )
      preambleStmts.forEach(stmt => appendToMapArray(
        generatedPreambleStmts,
        vineCompFnCtx,
        preamble.slice(
          stmt.start!,
          stmt.end!,
        ),
      ))

      // For inline mode, store the generated inline render function directly
      const finalCode = postProcessForRenderCodegen(code)
      templateCompileResults.set(vineCompFnCtx, finalCode)

      // For inline mode, the setup function's return expression is the render function
      return finalCode
    },
  }
}

export function postProcessForRenderCodegen(codegen: string): string {
  return codegen
    // https://github.com/vue-vine/vue-vine/issues/171
    // Replace all `= _resolveComponent('...')`, where '...' is the component name,
    // with `= (typeof <toPascalCase('...')> === 'undefined' ? _resolveComponent('...') : <toPascalCase('...')>)`
    .replace(
      RE_RESOLVE_COMPONENT,
      (_match, componentName: string) => {
        const pascalComponentName = toPascalCase(componentName)
        return `= (typeof ${pascalComponentName} === 'undefined' ? _resolveComponent('${componentName}') : ${pascalComponentName});`
      },
    )
}
