import type { BindingTypes } from '@vue/compiler-dom'
import type {
  ArrayPattern,
  Directive,
  Identifier,
  Node,
  ObjectPattern,
  Statement,
  VariableDeclaration,
} from '../ast'
import type { VineFileAstCollection } from '../ast-collect'
import type {
  VineAnalyzeCtx as AnalyzeCtx,
  VineFileCtx,
  VineUserImport,
} from '../types'
import type { InternalAnalyzeRunner, TopLevelBindingEntry } from './types'
import {
  canNeverBeRef,
  getFunctionPickedInfos,
  getImportStatements,
  getNodeLocation,
  isArrayPattern,
  isBlockStatement,
  isCallOf,
  isClassDeclaration,
  isDeclaration,
  isExportDefaultDeclaration,
  isExportNamedDeclaration,
  isFunctionDeclaration,
  isIdentifier,
  isImportDefaultSpecifier,
  isImportNamespaceSpecifier,
  isImportSpecifier,
  isObjectPattern,
  isStaticNode,
  isStringLiteral,
  isTSEnumDeclaration,
  isVariableDeclaration,
  isVariableDeclarator,
  isVineCompFnDecl,
} from '../ast'
import { VineBindingTypes } from '../constants'
import { isImportUsed } from '../template/import-usage-check'

function registerBinding(
  bindings: Record<string, BindingTypes>,
  node: Identifier,
  type: BindingTypes,
) {
  bindings[node.name] = type
}

function walkPattern(
  node: Node,
  bindings: Record<string, BindingTypes>,
  isConst: boolean,
) {
  if (node.type === 'Identifier') {
    const type = isConst
      ? VineBindingTypes.SETUP_MAYBE_REF
      : VineBindingTypes.SETUP_LET
    registerBinding(bindings, node, type)
  }
  else if (node.type === 'RestElement') {
    // Argument can only be an identifier when destructuring
    const type = isConst ? VineBindingTypes.SETUP_CONST : VineBindingTypes.SETUP_LET
    registerBinding(bindings, node.argument as Identifier, type)
  }
  else if (node.type === 'ObjectPattern') {
    walkObjectPattern(node as ObjectPattern, bindings, isConst)
  }
  else if (node.type === 'ArrayPattern') {
    walkArrayPattern(node as ArrayPattern, bindings, isConst)
  }
  else if (node.type === 'AssignmentPattern') {
    if (node.left.type === 'Identifier') {
      const type = isConst
        ? VineBindingTypes.SETUP_MAYBE_REF
        : VineBindingTypes.SETUP_LET
      registerBinding(bindings, node.left, type)
    }
    else {
      walkPattern(node.left, bindings, isConst)
    }
  }
}

function walkArrayPattern(
  node: ArrayPattern,
  bindings: Record<string, BindingTypes>,
  isConst: boolean,
) {
  for (const e of node.elements) {
    if (!e)
      continue
    walkPattern(e, bindings, isConst)
  }
}

function walkObjectPattern(
  node: ObjectPattern,
  bindings: Record<string, BindingTypes>,
  isConst: boolean,
) {
  for (const p of node.properties) {
    if (p.type === 'Property') {
      if (p.shorthand && p.key.type === 'Identifier') {
        // Shorthand: `const { x } = ...`
        const type = isConst
          ? VineBindingTypes.SETUP_MAYBE_REF
          : VineBindingTypes.SETUP_LET
        registerBinding(bindings, p.key, type)
      }
      else {
        walkPattern(p.value, bindings, isConst)
      }
    }
    else {
      // Rest element: argument can only be an identifier when destructuring
      const type = isConst ? VineBindingTypes.SETUP_CONST : VineBindingTypes.SETUP_LET
      registerBinding(bindings, p.argument as Identifier, type)
    }
  }
}

function analyzeVariableDeclarationForBindings(
  { vineFileCtx, vineCompFnCtx }: AnalyzeCtx,
  stmt: VariableDeclaration,
) {
  const userImportAliases = { ...vineFileCtx.vueImportAliases }
  const userReactiveBinding = userImportAliases.reactive
  const allDeclarators = stmt.declarations
  const isConst = stmt.kind === 'const'
  const isAllLiteral = (
    isConst
    && allDeclarators.every(
      decl => (
        isIdentifier(decl.id)
        && decl.init
        && isStaticNode(decl.init)
      ),
    )
  )

  for (const varDecl of allDeclarators) {
    if (isIdentifier(varDecl.id) && varDecl.init) {
      let bindingType
      if (
        isAllLiteral || (isConst && isStaticNode(varDecl.init))
      ) {
        bindingType = VineBindingTypes.LITERAL_CONST
      }
      else if (isCallOf(varDecl.init, userReactiveBinding)) {
        // Treat reactive() calls as mutable reactive bindings
        bindingType = isConst
          ? VineBindingTypes.SETUP_REACTIVE_CONST
          : VineBindingTypes.SETUP_LET
      }
      else if (
        // Mark const declarations that can never be refs so generated render code skips unref()
        isConst && canNeverBeRef(varDecl.init, userReactiveBinding)
      ) {
        bindingType = VineBindingTypes.SETUP_CONST
      }
      else if (isConst) {
        if (
          isCallOf(
            varDecl.init,
            m =>
              m === userImportAliases.ref
              || m === userImportAliases.computed
              || m === userImportAliases.shallowRef
              || m === userImportAliases.customRef
              || m === userImportAliases.toRef,
          )
        ) {
          bindingType = VineBindingTypes.SETUP_REF
        }
        else {
          bindingType = VineBindingTypes.SETUP_MAYBE_REF
        }
      }
      else {
        bindingType = VineBindingTypes.SETUP_LET
      }
      registerBinding(vineCompFnCtx.bindings, varDecl.id, bindingType)
    }
    else if (isObjectPattern(varDecl.id)) {
      walkObjectPattern(
        varDecl.id,
        vineCompFnCtx.bindings,
        isConst,
      )
    }
    else if (isArrayPattern(varDecl.id)) {
      walkArrayPattern(
        varDecl.id,
        vineCompFnCtx.bindings,
        isConst,
      )
    }
  }

  return isAllLiteral
}

function analyzeVineFnBodyStmtForBindings(
  analyzeCtx: AnalyzeCtx,
  stmt: Statement | Directive,
) {
  const { vineCompFnCtx } = analyzeCtx
  let isAllLiteral = false
  switch (stmt.type) {
    case 'VariableDeclaration':
      isAllLiteral = analyzeVariableDeclarationForBindings(analyzeCtx, stmt)
      break
    case 'TSEnumDeclaration':
      // Enum should always be a literal const
      vineCompFnCtx.bindings[stmt.id!.name] = VineBindingTypes.LITERAL_CONST
      break
    case 'FunctionDeclaration':
    case 'ClassDeclaration':
      vineCompFnCtx.bindings[stmt.id!.name] = VineBindingTypes.SETUP_CONST
      break
    default:
      break
  }
  return isAllLiteral
}

export function computeTopLevelBindings(
  vineFileCtx: VineFileCtx,
  fileAstCollection: VineFileAstCollection,
): TopLevelBindingEntry[] {
  const entries: TopLevelBindingEntry[] = []
  for (const stmt of vineFileCtx.root.program.body) {
    if (!isDeclaration(stmt) && !isExportNamedDeclaration(stmt) && !isExportDefaultDeclaration(stmt)) {
      continue
    }
    const pickedInfos = fileAstCollection.fnDeclInfos.get(stmt)
    if (pickedInfos) {
      for (const { fnName } of pickedInfos) {
        entries.push({ name: fnName, type: VineBindingTypes.SETUP_CONST, overwrite: true })
      }
      continue
    }
    if (isVineCompFnDecl(stmt)) {
      const infos = getFunctionPickedInfos(stmt)
      for (const { fnName } of infos) {
        entries.push({ name: fnName, type: VineBindingTypes.SETUP_CONST, overwrite: true })
      }
      continue
    }

    let declStmt: Node = stmt
    if (
      (isExportDefaultDeclaration(declStmt)
        || isExportNamedDeclaration(declStmt))
      && isDeclaration(declStmt.declaration)
    ) {
      declStmt = declStmt.declaration
    }

    if (isVariableDeclaration(declStmt)) {
      const bindingType = declStmt.kind === 'const'
        ? VineBindingTypes.LITERAL_CONST
        : VineBindingTypes.SETUP_LET
      for (const decl of declStmt.declarations) {
        if (isVariableDeclarator(decl)) {
          if (isIdentifier(decl.id)) {
            entries.push({ name: decl.id.name, type: bindingType, overwrite: false })
          }
          // Support destructured top-level declarations
          else if (isObjectPattern(decl.id)) {
            for (const p of decl.id.properties) {
              if (p.type === 'Property' && isIdentifier(p.key)) {
                entries.push({ name: p.key.name, type: bindingType, overwrite: false })
              }
              else if (p.type === 'RestElement' && isIdentifier(p.argument)) {
                entries.push({ name: p.argument.name, type: bindingType, overwrite: false })
              }
            }
          }
          else if (isArrayPattern(decl.id)) {
            for (const el of decl.id.elements) {
              if (el && el.type === 'Identifier') {
                entries.push({ name: el.name, type: bindingType, overwrite: false })
              }
            }
          }
        }
      }
    }
    else if (
      (
        isFunctionDeclaration(declStmt)
        || isClassDeclaration(declStmt)
      ) && declStmt.id
    ) {
      entries.push({ name: declStmt.id.name, type: VineBindingTypes.LITERAL_CONST, overwrite: true })
    }
    else if (isTSEnumDeclaration(declStmt)) {
      entries.push({ name: declStmt.id!.name, type: VineBindingTypes.LITERAL_CONST, overwrite: false })
    }
  }
  return entries
}

export const analyzeVineBindings: InternalAnalyzeRunner = (
  analyzeCtx,
  fnItselfNode,
) => {
  const { vineFileCtx, vineCompFnCtx, compFnCollection, topLevelBindings } = analyzeCtx
  const fnBody = fnItselfNode.body
  if (!isBlockStatement(fnBody)) {
    return
  }
  const macroCallStmts = compFnCollection?.macroCallStmts
  for (const stmt of fnBody.body) {
    if (macroCallStmts?.has(stmt)) {
      continue
    }
    const isAllLiteral = analyzeVineFnBodyStmtForBindings(analyzeCtx, stmt)
    if (isAllLiteral) {
      vineCompFnCtx.hoistSetupStmts.push(stmt)
    }
  }

  // Mark bindings for all user imports
  for (const [importName, {
    isType,
    isNamespace,
    isDefault,
    source,
  }] of Object.entries(vineFileCtx.userImports)) {
    if (isType) {
      continue
    }
    const isSetupConst = isNamespace
      || (isDefault && source.endsWith('.vue'))
      || source === 'vue'
    vineCompFnCtx.bindings[importName]
      = isSetupConst
        ? VineBindingTypes.SETUP_CONST
        : VineBindingTypes.SETUP_MAYBE_REF
  }

  // Append all valid top-level declarations to current VCF's bindings
  // so Vue's template compiler knows how to resolve them.
  for (const entry of topLevelBindings) {
    if (entry.overwrite) {
      vineCompFnCtx.bindings[entry.name] = entry.type
    }
    else {
      vineCompFnCtx.bindings[entry.name] ??= entry.type
    }
  }
}

export function analyzeFileImportStmts(
  vineFileCtx: VineFileCtx,
): void {
  const { root } = vineFileCtx
  const fileImportStmts = getImportStatements(root)
  if (!fileImportStmts.length) {
    return
  }
  for (const importStmt of fileImportStmts) {
    const source = importStmt.source.value
    const isImportTypeStmt = importStmt.importKind === 'type'
    const allSpecifiers = importStmt.specifiers
    for (const spec of allSpecifiers) {
      const importMeta: VineUserImport = {
        source,
        isType: isImportTypeStmt,
      }
      if (isImportSpecifier(spec)) {
        const importedName = isStringLiteral(spec.imported)
          ? spec.imported.value
          : spec.imported.name
        const localName = spec.local.name
        if (spec.importKind === 'type') {
          // `import { type XXX } from '...'`
          importMeta.isType = true
        }
        else if (importedName === 'default') {
          // `import { default as XXX } from '...'`
          importMeta.isDefault = true
        }
        if (source === 'vue') {
          vineFileCtx.vueImportAliases[importedName] = localName || importedName
        }
        vineFileCtx.userImports[localName] = importMeta
      }
      else if (isImportNamespaceSpecifier(spec)) {
        // `import * as xxx from '...'`
        importMeta.isNamespace = true
        vineFileCtx.userImports[spec.local.name] = importMeta
      }
      else if (isImportDefaultSpecifier(spec)) {
        // `import xxx from '...'`
        importMeta.isDefault = true
        vineFileCtx.userImports[spec.local.name] = importMeta
      }

      const specLocalName = spec.local.name
      importMeta.isUsedInTemplate = compFnCtx => isImportUsed(compFnCtx, specLocalName)
    }
  }
  const lastImportStmt = fileImportStmts[fileImportStmts.length - 1]
  vineFileCtx.importsLastLine = getNodeLocation(vineFileCtx, lastImportStmt)
}
