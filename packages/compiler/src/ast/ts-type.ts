import type { CallExpression, Node, TSPropertySignature } from './types'
import {
  isBigIntLiteral,
  isBooleanLiteral,
  isIdentifier,
  isNullLiteral,
  isNumericLiteral,
  isStringLiteral,
} from './guards'
import { isTSWrapperNode } from './identifiers'

export function getTSTypeLiteralPropertySignatureName(tsTypeLit: TSPropertySignature): string {
  return isIdentifier(tsTypeLit.key)
    ? tsTypeLit.key.name
    : isStringLiteral(tsTypeLit.key)
      ? tsTypeLit.key.value
      : ''
}

export function unwrapTSNode(node: Node): Node {
  if (isTSWrapperNode(node)) {
    return unwrapTSNode((node as { expression: Node }).expression)
  }
  return node
}

export function isStaticNode(node: Node): boolean {
  node = unwrapTSNode(node)

  switch (node.type) {
    case 'UnaryExpression': // void 0, !true
      return isStaticNode(node.argument)

    case 'LogicalExpression': // 1 > 2
    case 'BinaryExpression': // 1 + 2
      return isStaticNode(node.left) && isStaticNode(node.right)

    case 'ConditionalExpression':
      // 1 ? 2 : 3
      return (
        isStaticNode(node.test)
        && isStaticNode(node.consequent)
        && isStaticNode(node.alternate)
      )

    case 'SequenceExpression': // (1, 2)
    case 'TemplateLiteral': // `foo${1}`
      return node.expressions.every(expr => isStaticNode(expr))

    case 'ParenthesizedExpression': // (1)
      return isStaticNode(node.expression)

    case 'Literal':
      return (
        isStringLiteral(node)
        || isNumericLiteral(node)
        || isBooleanLiteral(node)
        || isNullLiteral(node)
        || isBigIntLiteral(node)
      )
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
  return node.type === 'Literal' || node.type.endsWith('Literal')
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
      return isLiteralNode(node)
  }
}

export function tryInferExpressionTSType(node: Node): string {
  if (isBooleanLiteral(node)) {
    return 'boolean'
  }
  if (isNumericLiteral(node)) {
    return 'number'
  }
  if (isBigIntLiteral(node)) {
    return 'bigint'
  }
  if (isStringLiteral(node)) {
    return 'string'
  }
  if (isNullLiteral(node)) {
    return 'null'
  }
  if (isIdentifier(node)) {
    return node.name === 'undefined' ? 'undefined' : `typeof ${node.name}`
  }
  return 'any'
}
