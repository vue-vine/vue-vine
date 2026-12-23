import type {
  ArrayExpression,
  ArrayPattern,
  ArrowFunctionExpression,
  AssignmentPattern,
  AwaitExpression,
  BigIntLiteral,
  BindingProperty,
  BlockLikeStatement,
  BooleanLiteral,
  CallExpression,
  Class,
  Declaration,
  ExportDefaultDeclaration,
  ExportNamedDeclaration,
  ExpressionStatement,
  Function,
  FunctionNode,
  Identifier,
  ImportDeclaration,
  ImportDefaultSpecifier,
  ImportNamespaceSpecifier,
  ImportSpecifier,
  MemberExpression,
  Node,
  NullLiteral,
  NumericLiteral,
  ObjectExpression,
  ObjectMethodProperty,
  ObjectPattern,
  ObjectProperty,
  PropertyNode,
  RestElement,
  ReturnStatement,
  SpreadElement,
  StringLiteral,
  TaggedTemplateExpression,
  TemplateLiteral,
  TSAnyKeyword,
  TSArrayType,
  TSBigIntKeyword,
  TSBooleanKeyword,
  TSConstructorType,
  TSEnumDeclaration,
  TSFunctionType,
  TSInterfaceDeclaration,
  TSLiteralType,
  TSMethodSignature,
  TSNeverKeyword,
  TSNullKeyword,
  TSNumberKeyword,
  TSObjectKeyword,
  TSParenthesizedType,
  TSPropertySignature,
  TSStringKeyword,
  TSSymbolKeyword,
  TSTupleType,
  TSTypeAliasDeclaration,
  TSTypeAnnotation,
  TSTypeLiteral,
  TSTypeOperator,
  TSTypeReference,
  TSUndefinedKeyword,
  TSUnionType,
  TSUnknownKeyword,
  TSVoidKeyword,
  UnaryExpression,
  VariableDeclaration,
  VariableDeclarator,
} from './types'

export function isAstNode(node: unknown): node is Node {
  return typeof node === 'object' && node !== null && typeof (node as { type?: unknown }).type === 'string'
}

export function isIdentifier(node: unknown): node is Identifier {
  return isAstNode(node) && node.type === 'Identifier'
}

export function isStringLiteral(node: unknown): node is StringLiteral {
  return isAstNode(node) && node.type === 'Literal' && typeof (node as { value?: unknown }).value === 'string'
}

export function isNumericLiteral(node: unknown): node is NumericLiteral {
  return isAstNode(node) && node.type === 'Literal' && typeof (node as { value?: unknown }).value === 'number'
}

export function isBooleanLiteral(node: unknown): node is BooleanLiteral {
  return isAstNode(node) && node.type === 'Literal' && typeof (node as { value?: unknown }).value === 'boolean'
}

export function isNullLiteral(node: unknown): node is NullLiteral {
  return (
    isAstNode(node)
    && node.type === 'Literal'
    && (node as { value?: unknown }).value === null
    && !('regex' in node && (node as { regex?: unknown }).regex)
  )
}

export function isBigIntLiteral(node: unknown): node is BigIntLiteral {
  return (
    isAstNode(node)
    && node.type === 'Literal'
    && (
      typeof (node as { value?: unknown }).value === 'bigint'
      || typeof (node as { bigint?: unknown }).bigint === 'string'
    )
  )
}

export function isTemplateLiteral(node: unknown): node is TemplateLiteral {
  return isAstNode(node) && node.type === 'TemplateLiteral'
}

export function isTaggedTemplateExpression(node: unknown): node is TaggedTemplateExpression {
  return isAstNode(node) && node.type === 'TaggedTemplateExpression'
}

export function isCallExpression(node: unknown): node is CallExpression {
  return isAstNode(node) && node.type === 'CallExpression'
}

export function isMemberExpression(node: unknown): node is MemberExpression {
  return isAstNode(node) && node.type === 'MemberExpression'
}

export function isAwaitExpression(node: unknown): node is AwaitExpression {
  return isAstNode(node) && node.type === 'AwaitExpression'
}

export function isUnaryExpression(node: unknown): node is UnaryExpression {
  return isAstNode(node) && node.type === 'UnaryExpression'
}

export function isArrayExpression(node: unknown): node is ArrayExpression {
  return isAstNode(node) && node.type === 'ArrayExpression'
}

export function isObjectExpression(node: unknown): node is ObjectExpression {
  return isAstNode(node) && node.type === 'ObjectExpression'
}

export function isProperty(node: unknown): node is PropertyNode {
  return isAstNode(node) && node.type === 'Property'
}

export function isObjectProperty(node: unknown): node is ObjectProperty | BindingProperty {
  return (
    isAstNode(node)
    && node.type === 'Property'
    && !(node as PropertyNode).method
    && (node as PropertyNode).kind === 'init'
  )
}

export function isObjectMethod(node: unknown): node is ObjectMethodProperty {
  return (
    isAstNode(node)
    && node.type === 'Property'
    && (
      Boolean((node as PropertyNode).method)
      || (node as PropertyNode).kind === 'get'
      || (node as PropertyNode).kind === 'set'
    )
  )
}

export function isSpreadElement(node: unknown): node is SpreadElement {
  return isAstNode(node) && node.type === 'SpreadElement'
}

export function isArrayPattern(node: unknown): node is ArrayPattern {
  return isAstNode(node) && node.type === 'ArrayPattern'
}

export function isObjectPattern(node: unknown): node is ObjectPattern {
  return isAstNode(node) && node.type === 'ObjectPattern'
}

export function isAssignmentPattern(node: unknown): node is AssignmentPattern {
  return isAstNode(node) && node.type === 'AssignmentPattern'
}

export function isRestElement(node: unknown): node is RestElement {
  return isAstNode(node) && node.type === 'RestElement'
}

export function isBlockStatement(node: unknown): node is BlockLikeStatement {
  return isAstNode(node) && node.type === 'BlockStatement'
}

export function isExpressionStatement(node: unknown): node is ExpressionStatement {
  return isAstNode(node) && node.type === 'ExpressionStatement'
}

export function isReturnStatement(node: unknown): node is ReturnStatement {
  return isAstNode(node) && node.type === 'ReturnStatement'
}

export function isVariableDeclaration(node: unknown): node is VariableDeclaration {
  return isAstNode(node) && node.type === 'VariableDeclaration'
}

export function isVariableDeclarator(node: unknown): node is VariableDeclarator {
  return isAstNode(node) && node.type === 'VariableDeclarator'
}

export function isFunctionDeclaration(node: unknown): node is Function & { type: 'FunctionDeclaration' } {
  return isAstNode(node) && node.type === 'FunctionDeclaration'
}

export function isFunctionExpression(node: unknown): node is Function & { type: 'FunctionExpression' } {
  return isAstNode(node) && node.type === 'FunctionExpression'
}

export function isArrowFunctionExpression(node: unknown): node is ArrowFunctionExpression {
  return isAstNode(node) && node.type === 'ArrowFunctionExpression'
}

export function isFunctionNode(node: unknown): node is FunctionNode {
  return (
    isFunctionDeclaration(node)
    || isFunctionExpression(node)
    || isArrowFunctionExpression(node)
  )
}

export function isClassDeclaration(node: unknown): node is Class & { type: 'ClassDeclaration' } {
  return isAstNode(node) && node.type === 'ClassDeclaration'
}

const DECLARATION_NODE_TYPES = new Set([
  'VariableDeclaration',
  'FunctionDeclaration',
  'ClassDeclaration',
  'ExportNamedDeclaration',
  'ExportDefaultDeclaration',
  'ExportAllDeclaration',
  'ImportDeclaration',
  'TSTypeAliasDeclaration',
  'TSInterfaceDeclaration',
  'TSEnumDeclaration',
  'TSModuleDeclaration',
  'TSDeclareFunction',
  'TSImportEqualsDeclaration',
])

export function isDeclaration(node: unknown): node is Declaration {
  return isAstNode(node) && DECLARATION_NODE_TYPES.has(node.type)
}

export function isImportDeclaration(node: unknown): node is ImportDeclaration {
  return isAstNode(node) && node.type === 'ImportDeclaration'
}

export function isImportSpecifier(node: unknown): node is ImportSpecifier {
  return isAstNode(node) && node.type === 'ImportSpecifier'
}

export function isImportDefaultSpecifier(node: unknown): node is ImportDefaultSpecifier {
  return isAstNode(node) && node.type === 'ImportDefaultSpecifier'
}

export function isImportNamespaceSpecifier(node: unknown): node is ImportNamespaceSpecifier {
  return isAstNode(node) && node.type === 'ImportNamespaceSpecifier'
}

export function isExportNamedDeclaration(node: unknown): node is ExportNamedDeclaration {
  return isAstNode(node) && node.type === 'ExportNamedDeclaration'
}

export function isExportDefaultDeclaration(node: unknown): node is ExportDefaultDeclaration {
  return isAstNode(node) && node.type === 'ExportDefaultDeclaration'
}

export function isTSEnumDeclaration(node: unknown): node is TSEnumDeclaration {
  return isAstNode(node) && node.type === 'TSEnumDeclaration'
}

export function isTSInterfaceDeclaration(node: unknown): node is TSInterfaceDeclaration {
  return isAstNode(node) && node.type === 'TSInterfaceDeclaration'
}

export function isTSTypeAliasDeclaration(node: unknown): node is TSTypeAliasDeclaration {
  return isAstNode(node) && node.type === 'TSTypeAliasDeclaration'
}

export function isTSTypeAnnotation(node: unknown): node is TSTypeAnnotation {
  return isAstNode(node) && node.type === 'TSTypeAnnotation'
}

export function isTSTypeLiteral(node: unknown): node is TSTypeLiteral {
  return isAstNode(node) && node.type === 'TSTypeLiteral'
}

export function isTSPropertySignature(node: unknown): node is TSPropertySignature {
  return isAstNode(node) && node.type === 'TSPropertySignature'
}

export function isTSMethodSignature(node: unknown): node is TSMethodSignature {
  return isAstNode(node) && node.type === 'TSMethodSignature'
}

export function isTSFunctionType(node: unknown): node is TSFunctionType {
  return isAstNode(node) && node.type === 'TSFunctionType'
}

export function isTSConstructorType(node: unknown): node is TSConstructorType {
  return isAstNode(node) && node.type === 'TSConstructorType'
}

export function isTSTypeReference(node: unknown): node is TSTypeReference {
  return isAstNode(node) && node.type === 'TSTypeReference'
}

export function isTSLiteralType(node: unknown): node is TSLiteralType {
  return isAstNode(node) && node.type === 'TSLiteralType'
}

export function isTSParenthesizedType(node: unknown): node is TSParenthesizedType {
  return isAstNode(node) && node.type === 'TSParenthesizedType'
}

export function isTSUnionType(node: unknown): node is TSUnionType {
  return isAstNode(node) && node.type === 'TSUnionType'
}

export function isTSArrayType(node: unknown): node is TSArrayType {
  return isAstNode(node) && node.type === 'TSArrayType'
}

export function isTSTupleType(node: unknown): node is TSTupleType {
  return isAstNode(node) && node.type === 'TSTupleType'
}

export function isTSTypeOperator(node: unknown): node is TSTypeOperator {
  return isAstNode(node) && node.type === 'TSTypeOperator'
}

export function isTSBooleanKeyword(node: unknown): node is TSBooleanKeyword {
  return isAstNode(node) && node.type === 'TSBooleanKeyword'
}

export function isTSStringKeyword(node: unknown): node is TSStringKeyword {
  return isAstNode(node) && node.type === 'TSStringKeyword'
}

export function isTSNumberKeyword(node: unknown): node is TSNumberKeyword {
  return isAstNode(node) && node.type === 'TSNumberKeyword'
}

export function isTSSymbolKeyword(node: unknown): node is TSSymbolKeyword {
  return isAstNode(node) && node.type === 'TSSymbolKeyword'
}

export function isTSBigIntKeyword(node: unknown): node is TSBigIntKeyword {
  return isAstNode(node) && node.type === 'TSBigIntKeyword'
}

export function isTSNullKeyword(node: unknown): node is TSNullKeyword {
  return isAstNode(node) && node.type === 'TSNullKeyword'
}

export function isTSUndefinedKeyword(node: unknown): node is TSUndefinedKeyword {
  return isAstNode(node) && node.type === 'TSUndefinedKeyword'
}

export function isTSVoidKeyword(node: unknown): node is TSVoidKeyword {
  return isAstNode(node) && node.type === 'TSVoidKeyword'
}

export function isTSAnyKeyword(node: unknown): node is TSAnyKeyword {
  return isAstNode(node) && node.type === 'TSAnyKeyword'
}

export function isTSUnknownKeyword(node: unknown): node is TSUnknownKeyword {
  return isAstNode(node) && node.type === 'TSUnknownKeyword'
}

export function isTSNeverKeyword(node: unknown): node is TSNeverKeyword {
  return isAstNode(node) && node.type === 'TSNeverKeyword'
}

export function isTSObjectKeyword(node: unknown): node is TSObjectKeyword {
  return isAstNode(node) && node.type === 'TSObjectKeyword'
}
