import type {
  ArrowFunctionExpression,
  BindingIdentifier,
  BindingProperty,
  BindingRestElement,
  BlockStatement,
  Comment,
  FormalParameterRest,
  Function,
  FunctionBody,
  IdentifierName,
  IdentifierReference,
  ObjectMethodProperty,
  ObjectProperty,
  ParamPattern,
  ParseResult,
  ParserOptions,
  Program,
} from 'oxc-parser'

export type {
  ArrayExpression,
  ArrayPattern,
  ArrowFunctionExpression,
  AssignmentPattern,
  AwaitExpression,
  BigIntLiteral,
  BindingIdentifier,
  BindingPattern,
  BindingProperty,
  BindingRestElement,
  BlockStatement,
  BooleanLiteral,
  CallExpression,
  Class,
  Comment,
  Declaration,
  Directive,
  ExportDefaultDeclaration,
  ExportNamedDeclaration,
  Expression,
  ExpressionStatement,
  FormalParameter,
  FormalParameterRest,
  Function,
  FunctionBody,
  IdentifierName,
  IdentifierReference,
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
  ParamPattern,
  ParseResult,
  ParserOptions,
  Program,
  PropertyKey,
  RegExpLiteral,
  ReturnStatement,
  Span,
  SpreadElement,
  Statement,
  StringLiteral,
  TaggedTemplateExpression,
  TemplateElement,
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
  TSSignature,
  TSStringKeyword,
  TSSymbolKeyword,
  TSTupleType,
  TSType,
  TSTypeAliasDeclaration,
  TSTypeAnnotation,
  TSTypeLiteral,
  TSTypeOperator,
  TSTypeParameterDeclaration,
  TSTypeReference,
  TSUndefinedKeyword,
  TSUnionType,
  TSUnknownKeyword,
  TSVoidKeyword,
  UnaryExpression,
  VariableDeclaration,
  VariableDeclarator,
} from 'oxc-parser'

export type Identifier = BindingIdentifier | IdentifierReference | IdentifierName
export type RestElement = BindingRestElement | FormalParameterRest
export type PropertyNode = ObjectProperty | ObjectMethodProperty | BindingProperty
export type FunctionNode = (Function & { type: 'FunctionDeclaration' | 'FunctionExpression' }) | ArrowFunctionExpression
export type FunctionParams = ParamPattern[]
export type BlockLikeStatement = BlockStatement | FunctionBody
export type VineAstRoot = ParseResult
export type VineParseOptions = ParserOptions
export type VineComment = Comment
export type VineProgram = Program

export interface SourcePosition {
  line: number
  column: number
  index: number
}

export interface SourceLocation {
  start: SourcePosition
  end: SourcePosition
  filename?: string
  identifierName?: string | null
}
