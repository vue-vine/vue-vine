import type { CallExpression, Node, TSPropertySignature } from '@babel/types'
import { isIdentifier, isStringLiteral } from '@babel/types'
import { TS_NODE_TYPES } from '@vue/compiler-dom'

export function getTSTypeLiteralPropertySignatureName(tsTypeLit: TSPropertySignature): string {
  return isIdentifier(tsTypeLit.key)
    ? tsTypeLit.key.name
    : isStringLiteral(tsTypeLit.key)
      ? tsTypeLit.key.value
      : ''
}

export function unwrapTSNode(node: Node): Node {
  if (TS_NODE_TYPES.includes(node.type)) {
    return unwrapTSNode((node as { expression: Node }).expression)
  }
  else {
    return node
  }
}

export function isStaticNode(node: Node): boolean {
  node = unwrapTSNode(node)

  switch (node.type) {
    case 'UnaryExpression': // void 0, !true
      return isStaticNode(node.argument)

    case 'LogicalExpression': // 1 > 2
    case 'BinaryExpression': // 1 + 2
      return isStaticNode(node.left) && isStaticNode(node.right)

    case 'ConditionalExpression': {
      // 1 ? 2 : 3
      return (
        isStaticNode(node.test)
        && isStaticNode(node.consequent)
        && isStaticNode(node.alternate)
      )
    }

    case 'SequenceExpression': // (1, 2)
    case 'TemplateLiteral': // `foo${1}`
      return node.expressions.every(expr => isStaticNode(expr))

    case 'ParenthesizedExpression': // (1)
      return isStaticNode(node.expression)

    case 'StringLiteral':
    case 'NumericLiteral':
    case 'BooleanLiteral':
    case 'NullLiteral':
    case 'BigIntLiteral':
      return true
  }
  return false
}

export function isCallOf(
  node: Node | null | undefined,
  test: string | ((id: string) => boolean) | null | undefined,
): node is CallExpression {
  return !!(
    node
    && test
    && node.type === 'CallExpression'
    && node.callee.type === 'Identifier'
    && (typeof test === 'string'
      ? node.callee.name === test
      : test(node.callee.name))
  )
}

export function isLiteralNode(node: Node): boolean {
  return node.type.endsWith('Literal')
}

export function canNeverBeRef(node: Node, userReactiveImport?: string): boolean {
  if (isCallOf(node, userReactiveImport)) {
    return true
  }
  switch (node.type) {
    case 'UnaryExpression':
    case 'BinaryExpression':
    case 'ArrayExpression':
    case 'ObjectExpression':
    case 'FunctionExpression':
    case 'ArrowFunctionExpression':
    case 'UpdateExpression':
    case 'ClassExpression':
    case 'TaggedTemplateExpression':
      return true
    case 'SequenceExpression':
      return canNeverBeRef(
        node.expressions[node.expressions.length - 1],
        userReactiveImport,
      )
    default:
      if (isLiteralNode(node)) {
        return true
      }
      return false
  }
}

export function tryInferExpressionTSType(node: Node): string {
  switch (node.type) {
    case 'BooleanLiteral':
      return 'boolean'
    case 'NumericLiteral':
      return 'number'
    case 'BigIntLiteral':
      return 'bigint'
    case 'StringLiteral':
      return 'string'
    case 'NullLiteral':
      return 'null'
    case 'Identifier':
      return (
        node.name === 'undefined'
          ? 'undefined'
          : `typeof ${node.name}`
      )

    default:
      return 'any' // Cannot infer
  }
}
