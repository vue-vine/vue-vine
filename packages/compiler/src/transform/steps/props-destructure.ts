import type { BlockLikeStatement, Identifier, Node, VariableDeclaration } from '../../ast'
import type { SingleFnCompTransformCtx, TransformContext } from './types'
import {
  extractIdentifiers,
  getNodeLocation,
  isCallOf,
  isFunctionNode,
  isInDestructureAssignment,
  isReferencedIdentifier,
  isStaticProperty,
  isTSWrapperNode,
  unwrapTSNode,
  walkAst,
  walkFunctionParams,
} from '../../ast'
import { TO_REFS_HELPER } from '../../constants'
import { vineErr } from '../../diagnostics'
import { replaceRange } from '../../utils'
import { registerImport } from '../utils'
import { IDENT_RE } from './types'

function genPropsAccessExp(name: string, propsAlias: string): string {
  return IDENT_RE.test(name)
    ? `${propsAlias}.${name}`
    : `${propsAlias}[${JSON.stringify(name)}]`
}

export function generatePropsDestructure(
  transformCtx: TransformContext,
  fnTransformCtx: SingleFnCompTransformCtx,
): void {
  // Replace references to destructured prop identifiers
  // with access expressions like `x` to `props.x`

  const { vineFileCtx, compilerHooks, mergedImportsMap } = transformCtx
  const { vineCompFnCtx, vineCompFnBody } = fnTransformCtx

  if (Object.keys(vineCompFnCtx.propsDestructuredNames).length > 0) {
    // Add `const { ...< destructured names >... } = _toRefs(propsAlias)` to the top of the function
    const destructuredNames = Object.entries(vineCompFnCtx.propsDestructuredNames)
      .reduce((acc, [name, data]) => {
        if (data.isRest) {
          acc.push(`...${name}`)
        }
        else if (data.alias) {
          acc.push(`${IDENT_RE.test(name) ? name : `'${name}'`}: ${data.alias}`)
        }
        else {
          acc.push(IDENT_RE.test(name) ? name : `'${name}'`)
        }
        return acc
      }, [] as string[])

    vineFileCtx.fileMagicCode.prependLeft(
      vineCompFnBody.body[0].start!,
      `const { ${destructuredNames.join(', ')} } = _${TO_REFS_HELPER}(${vineCompFnCtx.propsAlias});\n`,
    )
    // Add `toRefs` import specifier
    registerImport(mergedImportsMap, 'vue', TO_REFS_HELPER, `_${TO_REFS_HELPER}`)
  }

  type Scope = Record<string, boolean>
  const rootScope: Scope = Object.create(null)
  const scopeStack: Scope[] = [rootScope]
  const excludedIds = new WeakSet<Identifier>()
  const parentStack: Node[] = []
  const propsLocalToPublicMap: Record<string, string> = Object.create(null)
  let currentScope = rootScope

  for (const [destructName, destructMeta] of Object.entries(vineCompFnCtx.propsDestructuredNames)) {
    const local = destructMeta.alias ?? destructName
    rootScope[local] = true
    propsLocalToPublicMap[local] = destructName
  }

  function pushScope() {
    currentScope = Object.create(currentScope)
    scopeStack.push(currentScope)
  }
  function popScope() {
    scopeStack.pop()
    currentScope = scopeStack[scopeStack.length - 1]
  }
  function registerLocalBinding(id: Identifier) {
    excludedIds.add(id)
    if (currentScope) {
      currentScope[id.name] = false
    }
  }
  function walkScope(node: BlockLikeStatement, isRoot = false) {
    for (const stmt of node.body) {
      if (stmt.type === 'VariableDeclaration') {
        walkVariableDeclaration(stmt, isRoot)
      }
      else if (
        stmt.type === 'FunctionDeclaration'
        || stmt.type === 'ClassDeclaration'
      ) {
        if (stmt.declare || !stmt.id)
          continue
        registerLocalBinding(stmt.id)
      }
      else if (
        (stmt.type === 'ForOfStatement' || stmt.type === 'ForInStatement')
        && stmt.left.type === 'VariableDeclaration'
      ) {
        walkVariableDeclaration(stmt.left)
      }
      else if (
        stmt.type === 'ExportNamedDeclaration'
        && stmt.declaration
        && stmt.declaration.type === 'VariableDeclaration'
      ) {
        walkVariableDeclaration(stmt.declaration, isRoot)
      }
      else if (
        stmt.type === 'LabeledStatement'
        && stmt.body.type === 'VariableDeclaration'
      ) {
        walkVariableDeclaration(stmt.body, isRoot)
      }
    }
  }
  function walkVariableDeclaration(stmt: VariableDeclaration, isRoot = false) {
    if (stmt.declare) {
      return
    }
    for (const decl of stmt.declarations) {
      const isDefineProps
        = isRoot && decl.init && isCallOf(unwrapTSNode(decl.init), 'defineProps')
      for (const id of extractIdentifiers(decl.id)) {
        if (isDefineProps) {
          // For defineProps destructure, only exclude them since they
          // are already passed in as knownProps
          excludedIds.add(id)
        }
        else {
          registerLocalBinding(id)
        }
      }
    }
  }
  function checkUsage(node: Node, method: string, alias = method) {
    if (isCallOf(node, alias)) {
      const arg = unwrapTSNode(node.arguments[0])
      if (arg.type === 'Identifier' && currentScope[arg.name]) {
        compilerHooks.onError(
          vineErr(
            { vineFileCtx, vineCompFnCtx },
            {
              msg: `"${arg.name}" is a destructured prop and should not be passed directly to ${method}(). `
                + `Pass a getter () => ${arg.name} instead.`,
              location: getNodeLocation(vineFileCtx, arg),
            },
          ),
        )
      }
    }
  }
  function rewriteId(id: Identifier, parent: Node, currentParentStack: Node[]) {
    if (
      (parent.type === 'AssignmentExpression' && id === parent.left)
      || parent.type === 'UpdateExpression'
    ) {
      compilerHooks.onError(
        vineErr(
          { vineFileCtx, vineCompFnCtx },
          {
            msg: `Cannot assign to destructured props as they are readonly.`,
            location: getNodeLocation(vineFileCtx, id),
          },
        ),
      )
    }

    const publicName = propsLocalToPublicMap[id.name]
    // If the current identifier is a rest prop, do not rewrite it.
    if (vineCompFnCtx.propsDestructuredNames[publicName]?.isRest) {
      return
    }

    if (isStaticProperty(parent) && parent.shorthand) {
      // Let binding used in a property shorthand; skip for destructure patterns
      const isInPattern = currentParentStack[currentParentStack.length - 2]?.type === 'ObjectPattern'
      if (
        !isInPattern
        || isInDestructureAssignment(parent, currentParentStack)
      ) {
        // const x = { prop } -> const x = { prop: propsAlias.prop }
        vineFileCtx.fileMagicCode.appendLeft(
          id.end!,
          `: ${genPropsAccessExp(publicName, vineCompFnCtx.propsAlias)}`,
        )
      }
    }
    else {
      // x --> propsAlias.x
      replaceRange(
        vineFileCtx.fileMagicCode,
        id.start!,
        id.end!,
        genPropsAccessExp(publicName, vineCompFnCtx.propsAlias),
      )
    }
  }

  walkScope(vineCompFnBody)

  walkAst(vineCompFnBody, {
    enter(node: Node, parent: Node | null) {
      parent && parentStack.push(parent)

      // Skip type nodes
      if (
        parent
        && parent.type.startsWith('TS')
        && !isTSWrapperNode(parent)
      ) {
        return this.skip()
      }

      checkUsage(node, 'watch', vineFileCtx.vueImportAliases.watch)
      checkUsage(node, 'toRef', vineFileCtx.vueImportAliases.toRef)

      // Function scopes
      if (isFunctionNode(node)) {
        pushScope()
        walkFunctionParams(node, registerLocalBinding)
        if (node.body && node.body.type === 'BlockStatement') {
          walkScope(node.body)
        }
        return
      }

      // Catch param
      if (node.type === 'CatchClause') {
        pushScope()
        if (node.param && node.param.type === 'Identifier') {
          registerLocalBinding(node.param)
        }
        walkScope(node.body)
        return
      }

      // Non-function block scopes
      if (node.type === 'BlockStatement' && parent && !isFunctionNode(parent)) {
        pushScope()
        walkScope(node)
        return
      }

      if (node.type === 'Identifier') {
        if (
          isReferencedIdentifier(node, parent!, parentStack)
          && !excludedIds.has(node)
        ) {
          if (currentScope[node.name]) {
            rewriteId(node, parent!, parentStack)
          }
        }
      }
    },
    leave(node: Node, parent: Node | null) {
      parent && parentStack.pop()
      if (
        (node.type === 'BlockStatement' && parent && !isFunctionNode(parent))
        || isFunctionNode(node)
      ) {
        popScope()
      }
    },
  })
}
