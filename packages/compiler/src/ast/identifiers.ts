import type {
  FunctionNode,
  Identifier,
  Node,
  PropertyNode,
} from './types'
import { isFunctionNode } from './guards'
import { walkAst } from './walk'

const TS_WRAPPER_TYPES = new Set([
  'TSAsExpression',
  'TSTypeAssertion',
  'TSNonNullExpression',
  'TSInstantiationExpression',
  'TSSatisfiesExpression',
])

export function isTSWrapperNode(node: Node): boolean {
  return TS_WRAPPER_TYPES.has(node.type)
}

export function isStaticProperty(node: Node | null | undefined): node is PropertyNode {
  return Boolean(node && node.type === 'Property' && !(node as PropertyNode).computed)
}

export function isInDestructureAssignment(
  parent: Node,
  parentStack: Node[],
): boolean {
  if (parent && (parent.type === 'Property' || parent.type === 'ArrayPattern')) {
    let i = parentStack.length
    while (i--) {
      const p = parentStack[i]
      if (p.type === 'AssignmentExpression') {
        return true
      }
      else if (p.type !== 'Property' && !p.type.endsWith('Pattern')) {
        break
      }
    }
  }
  return false
}

export function isInNewExpression(parentStack: Node[]): boolean {
  let i = parentStack.length
  while (i--) {
    const p = parentStack[i]
    if (p.type === 'NewExpression') {
      return true
    }
    else if (p.type !== 'MemberExpression') {
      break
    }
  }
  return false
}

/**
 * ESTree-native check for whether an `Identifier` is a runtime value reference
 * (as opposed to a declaration name, non-computed property key, label, or type).
 */
export function isReferencedIdentifier(
  id: Identifier,
  parent: Node | null,
  _parentStack: Node[],
): boolean {
  if (!parent) {
    return true
  }

  if (id.name === 'arguments') {
    return false
  }

  switch (parent.type) {
    case 'MemberExpression':
      if (parent.property === id && !parent.computed) {
        return false
      }
      return true

    case 'MetaProperty':
      return false

    case 'Property':
      // In ESTree, `Property` is used for both `ObjectExpression` and `ObjectPattern`.
      // A non-computed key is never a value reference (for shorthand `{ x }`,
      // `parent.value` is the reference identifier, while `parent.key` is the property name).
      if (parent.key === id && !parent.computed) {
        return false
      }
      return true

    case 'MethodDefinition':
    case 'PropertyDefinition':
    case 'AccessorProperty':
      if (parent.key === id && !parent.computed) {
        return false
      }
      return true

    case 'FunctionDeclaration':
    case 'FunctionExpression':
    case 'ArrowFunctionExpression':
      if ('id' in parent && parent.id === id) {
        return false
      }
      if (parent.params.includes(id as never)) {
        return false
      }
      return true

    case 'ClassDeclaration':
    case 'ClassExpression':
      return parent.id !== id

    case 'VariableDeclarator':
      return parent.id !== id

    case 'AssignmentPattern':
      return parent.left !== id

    case 'RestElement':
      return parent.argument !== id

    case 'ArrayPattern':
      return false

    case 'CatchClause':
      return parent.param !== id

    case 'LabeledStatement':
    case 'BreakStatement':
    case 'ContinueStatement':
      return false

    case 'ImportSpecifier':
    case 'ImportDefaultSpecifier':
    case 'ImportNamespaceSpecifier':
    case 'ExportSpecifier':
      return false

    case 'TSPropertySignature':
    case 'TSMethodSignature':
    case 'TSTypeParameter':
    case 'TSInterfaceDeclaration':
    case 'TSTypeAliasDeclaration':
    case 'TSEnumDeclaration':
    case 'TSEnumMember':
    case 'TSModuleDeclaration':
      return false

    case 'AssignmentExpression':
      if (parent.left === id) {
        return true
      }
      return true

    default:
      if (parent.type.startsWith('TS') && !TS_WRAPPER_TYPES.has(parent.type)) {
        return false
      }
      return true
  }
}

export function extractIdentifiers(
  param: Node,
  nodes: Identifier[] = [],
): Identifier[] {
  switch (param.type) {
    case 'Identifier':
      nodes.push(param)
      break

    case 'RestElement':
      extractIdentifiers(param.argument, nodes)
      break

    case 'ObjectPattern':
      for (const prop of param.properties) {
        if (prop.type === 'RestElement') {
          extractIdentifiers(prop.argument, nodes)
        }
        else {
          extractIdentifiers(prop.value, nodes)
        }
      }
      break

    case 'ArrayPattern':
      for (const element of param.elements) {
        if (element) {
          extractIdentifiers(element, nodes)
        }
      }
      break

    case 'AssignmentPattern':
      extractIdentifiers(param.left, nodes)
      break

    case 'TSParameterProperty':
      extractIdentifiers(param.parameter, nodes)
      break
  }
  return nodes
}

export function walkFunctionParams(
  node: FunctionNode,
  onIdent: (id: Identifier) => void,
): void {
  for (const param of node.params) {
    for (const id of extractIdentifiers(param)) {
      onIdent(id)
    }
  }
}

function walkBlockDeclarations(
  stmts: Node[],
  onIdent: (id: Identifier) => void,
): void {
  for (const stmt of stmts) {
    if (stmt.type === 'VariableDeclaration') {
      for (const decl of stmt.declarations) {
        for (const id of extractIdentifiers(decl.id)) {
          onIdent(id)
        }
      }
    }
    else if (
      (stmt.type === 'FunctionDeclaration' || stmt.type === 'ClassDeclaration')
      && stmt.id
    ) {
      onIdent(stmt.id)
    }
  }
}

/**
 * ESTree-native `walkIdentifiers` for checking referenced identifiers in an expression or block,
 * skipping locally-declared identifiers (function params, block-scoped variables/functions/classes,
 * loop variables, catch params) and TS types.
 */
export function walkIdentifiers(
  root: Node,
  onIdentifier: (id: Identifier) => void,
): void {
  const parentStack: Node[] = []
  const knownIds: Record<string, number> = Object.create(null)
  const blockScopeStack: Identifier[][] = []

  function markKnown(id: Identifier, delta: number) {
    knownIds[id.name] = (knownIds[id.name] || 0) + delta
  }

  walkAst(root, {
    enter(node, parent) {
      if (parent) {
        parentStack.push(parent)
      }

      if (parent && parent.type.startsWith('TS') && !TS_WRAPPER_TYPES.has(parent.type)) {
        this.skip()
        return
      }

      if (node.type === 'Identifier') {
        if (
          !knownIds[node.name]
          && isReferencedIdentifier(node, parent, parentStack)
        ) {
          onIdentifier(node)
        }
      }
      else if (isFunctionNode(node)) {
        if (node.type === 'FunctionExpression' && node.id) {
          markKnown(node.id, 1)
        }
        walkFunctionParams(node, id => markKnown(id, 1))
      }
      else if (node.type === 'BlockStatement' || node.type === 'Program') {
        const scopeIds: Identifier[] = []
        walkBlockDeclarations(node.body, (id) => {
          markKnown(id, 1)
          scopeIds.push(id)
        })
        blockScopeStack.push(scopeIds)
      }
      else if (
        node.type === 'ForStatement'
        || node.type === 'ForInStatement'
        || node.type === 'ForOfStatement'
      ) {
        const decl = node.type === 'ForStatement' ? node.init : node.left
        const scopeIds: Identifier[] = []
        if (decl && decl.type === 'VariableDeclaration') {
          walkBlockDeclarations([decl], (id) => {
            markKnown(id, 1)
            scopeIds.push(id)
          })
        }
        blockScopeStack.push(scopeIds)
      }
      else if (node.type === 'CatchClause' && node.param) {
        for (const id of extractIdentifiers(node.param)) {
          markKnown(id, 1)
        }
      }
    },
    leave(node, parent) {
      if (parent) {
        parentStack.pop()
      }
      if (isFunctionNode(node)) {
        if (node.type === 'FunctionExpression' && node.id) {
          markKnown(node.id, -1)
        }
        walkFunctionParams(node, id => markKnown(id, -1))
      }
      else if (
        node.type === 'BlockStatement'
        || node.type === 'Program'
        || node.type === 'ForStatement'
        || node.type === 'ForInStatement'
        || node.type === 'ForOfStatement'
      ) {
        const scopeIds = blockScopeStack.pop()
        if (scopeIds) {
          for (const id of scopeIds) {
            markKnown(id, -1)
          }
        }
      }
      else if (node.type === 'CatchClause' && node.param) {
        for (const id of extractIdentifiers(node.param)) {
          markKnown(id, -1)
        }
      }
    },
  })
}
