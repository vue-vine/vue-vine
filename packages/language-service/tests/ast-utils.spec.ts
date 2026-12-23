import type { AstBlockStatementLike, AstFunctionNodeLike } from '../src/ast-utils'
import { describe, expect, it } from 'vitest'
import {
  findFnDeclLeftParenIndex,
  getCallTypeArguments,
  getFirstStatementStartOffset,
  isBlockStatementNode,
  isExportNamedDeclarationNode,
  isFunctionDeclarationNode,
  isIdentifierNode,
  isStringLiteralNode,
  isTSTypeLiteralNode,
  isVariableDeclarationNode,
} from '../src/ast-utils'

function makeFnDecl(source: string, name?: string): AstFunctionNodeLike {
  const start = source.startsWith('async')
    ? 0
    : source.indexOf('function')
  const id = name
    ? {
        type: 'Identifier' as const,
        name,
        start: source.indexOf(name, start),
        end: source.indexOf(name, start) + name.length,
      }
    : null
  return {
    type: 'FunctionDeclaration',
    start,
    end: source.length,
    id,
  }
}

function makeFnExpr(source: string, startIndex: number, name?: string): AstFunctionNodeLike {
  const id = name
    ? {
        type: 'Identifier' as const,
        name,
        start: source.indexOf(name, startIndex),
        end: source.indexOf(name, startIndex) + name.length,
      }
    : null
  return {
    type: 'FunctionExpression',
    start: startIndex,
    end: source.length,
    id,
  }
}

function makeArrowFn(source: string, startIndex: number): AstFunctionNodeLike {
  return {
    type: 'ArrowFunctionExpression',
    start: startIndex,
    end: source.length,
  }
}

describe('findFnDeclLeftParenIndex', () => {
  describe('function declarations', () => {
    it('handles regular, async, generator, and anonymous function declarations', () => {
      const regular = 'function Foo() { return 1 }'
      expect(findFnDeclLeftParenIndex(makeFnDecl(regular, 'Foo'), regular)).toBe(regular.indexOf('('))

      const asyncFn = 'async function Foo(props: { a: number }) { return 1 }'
      expect(findFnDeclLeftParenIndex(makeFnDecl(asyncFn, 'Foo'), asyncFn)).toBe(asyncFn.indexOf('('))

      const genFn = 'function* Foo(props: P) { return 1 }'
      expect(findFnDeclLeftParenIndex(makeFnDecl(genFn, 'Foo'), genFn)).toBe(genFn.indexOf('('))

      const anonFn = 'export default function(props: P) { return 1 }'
      expect(findFnDeclLeftParenIndex(makeFnDecl(anonFn), anonFn)).toBe(anonFn.indexOf('('))
    })

    it('handles generic function declarations including nested generics and arrow types', () => {
      const simple = 'function Foo<T>(props: T) {}'
      expect(findFnDeclLeftParenIndex(makeFnDecl(simple, 'Foo'), simple)).toBe(simple.indexOf('(props'))

      const nested = 'function Foo<T extends Record<string, Array<number>>>(props: T) {}'
      expect(findFnDeclLeftParenIndex(makeFnDecl(nested, 'Foo'), nested)).toBe(nested.indexOf('(props'))

      const arrowInGeneric = 'function Foo<T extends (a: number) => void>(props: T) {}'
      expect(findFnDeclLeftParenIndex(makeFnDecl(arrowInGeneric, 'Foo'), arrowInGeneric))
        .toBe(arrowInGeneric.indexOf('(props'))
    })

    it('ignores parens and angle brackets inside strings and template literals in generics', () => {
      const quoted = 'function Foo<T = "(", U = \'>\'>(props: T) {}'
      expect(findFnDeclLeftParenIndex(makeFnDecl(quoted, 'Foo'), quoted)).toBe(quoted.indexOf('(props'))

      const escapedQuote = 'function Foo<T = "\\"(>">(props: T) {}'
      expect(findFnDeclLeftParenIndex(makeFnDecl(escapedQuote, 'Foo'), escapedQuote))
        .toBe(escapedQuote.indexOf('(props'))

      const template = `function Foo<T = \`(\${string})>\`>(props: T) {}`
      expect(findFnDeclLeftParenIndex(makeFnDecl(template, 'Foo'), template))
        .toBe(template.indexOf('(props'))

      const nestedTemplate = `function Foo<T = \`a\${'(' | '>'}b\`>(props: T) {}`
      expect(findFnDeclLeftParenIndex(makeFnDecl(nestedTemplate, 'Foo'), nestedTemplate))
        .toBe(nestedTemplate.indexOf('(props'))
    })

    it('skips line and block comments containing parens or angle brackets', () => {
      const blockComment = 'function Foo /* comment ( with > */ (props: P) {}'
      expect(findFnDeclLeftParenIndex(makeFnDecl(blockComment, 'Foo'), blockComment))
        .toBe(blockComment.indexOf('(props'))

      const lineComment = 'function Foo // comment ( here\n  (props: P) {}'
      expect(findFnDeclLeftParenIndex(makeFnDecl(lineComment, 'Foo'), lineComment))
        .toBe(lineComment.indexOf('(props'))

      const mixed = 'function Foo /* ( */ <T /* > ( */ = "("> /* ( */ (props: T) {}'
      expect(findFnDeclLeftParenIndex(makeFnDecl(mixed, 'Foo'), mixed))
        .toBe(mixed.indexOf('(props'))
    })
  })

  describe('function expressions', () => {
    it('handles anonymous, named, async, generator, and generic function expressions', () => {
      const anon = 'const Foo = function() {}'
      expect(findFnDeclLeftParenIndex(makeFnExpr(anon, anon.indexOf('function')), anon))
        .toBe(anon.indexOf('('))

      const named = 'const Foo = function Bar(props: P) {}'
      expect(findFnDeclLeftParenIndex(makeFnExpr(named, named.indexOf('function'), 'Bar'), named))
        .toBe(named.indexOf('(props'))

      const asyncGenGeneric = 'const Foo = async function* Bar<T extends () => void>(props: T) {}'
      expect(findFnDeclLeftParenIndex(
        makeFnExpr(asyncGenGeneric, asyncGenGeneric.indexOf('async'), 'Bar'),
        asyncGenGeneric,
      )).toBe(asyncGenGeneric.indexOf('(props'))
    })
  })

  describe('arrow functions', () => {
    it('handles standard, async, and generic arrow functions', () => {
      const basic = 'const Foo = () => {}'
      expect(findFnDeclLeftParenIndex(makeArrowFn(basic, basic.indexOf('(')), basic))
        .toBe(basic.indexOf('('))

      const asyncArrow = 'const Foo = async (props: P) => {}'
      expect(findFnDeclLeftParenIndex(makeArrowFn(asyncArrow, asyncArrow.indexOf('async')), asyncArrow))
        .toBe(asyncArrow.indexOf('(props'))

      const genericArrow = 'const Foo = <T>(props: T) => {}'
      expect(findFnDeclLeftParenIndex(makeArrowFn(genericArrow, genericArrow.indexOf('<')), genericArrow))
        .toBe(genericArrow.indexOf('(props'))

      const asyncGenericArrow = 'const Foo = async <T extends (x: string) => number>(props: T) => {}'
      expect(findFnDeclLeftParenIndex(
        makeArrowFn(asyncGenericArrow, asyncGenericArrow.indexOf('async')),
        asyncGenericArrow,
      )).toBe(asyncGenericArrow.indexOf('(props'))
    })

    it('returns NaN for unparenthesized single-parameter arrow functions without scanning into body', () => {
      const unparen = 'const Foo = props => bar(props)'
      expect(findFnDeclLeftParenIndex(makeArrowFn(unparen, unparen.indexOf('props')), unparen))
        .toBeNaN()
    })
  })
})

describe('getFirstStatementStartOffset', () => {
  it('uses leadingComments when attached (Babel AST)', () => {
    const body: AstBlockStatementLike = {
      type: 'BlockStatement',
      start: 10,
      body: [
        {
          type: 'VariableDeclaration',
          start: 35,
          leadingComments: [{ start: 15 }],
        },
      ],
    }
    expect(getFirstStatementStartOffset(body)).toBe(15)
  })

  it('falls back to scanning source comments when leadingComments is absent (ESTree / oxc AST)', () => {
    const source = 'function Foo() {\n  /** JSDoc */\n  const a = 1\n}'
    const bodyStart = source.indexOf('{')
    const stmtStart = source.indexOf('const a')
    const commentStart = source.indexOf('/**')
    const body: AstBlockStatementLike = {
      type: 'BlockStatement',
      start: bodyStart,
      body: [{ type: 'VariableDeclaration', start: stmtStart }],
    }
    expect(getFirstStatementStartOffset(body, source)).toBe(commentStart)
  })

  it('returns first statement start when there are no leading comments', () => {
    const source = 'function Foo() {\n  const a = 1\n}'
    const bodyStart = source.indexOf('{')
    const stmtStart = source.indexOf('const a')
    const body: AstBlockStatementLike = {
      type: 'BlockStatement',
      start: bodyStart,
      body: [{ type: 'VariableDeclaration', start: stmtStart }],
    }
    expect(getFirstStatementStartOffset(body, source)).toBe(stmtStart)
  })
})

describe('ast type guards', () => {
  it('supports both Babel StringLiteral and ESTree Literal string nodes', () => {
    expect(isStringLiteralNode({ type: 'StringLiteral', value: 'foo' })).toBe(true)
    expect(isStringLiteralNode({ type: 'Literal', value: 'foo' })).toBe(true)
    expect(isStringLiteralNode({ type: 'Literal', value: 123 })).toBe(false)
    expect(isStringLiteralNode(null)).toBe(false)
  })

  it('supports both typeArguments and typeParameters on CallExpression', () => {
    const params = [{ type: 'TSTypeLiteral' }]
    expect(getCallTypeArguments({
      type: 'CallExpression',
      callee: { type: 'Identifier' },
      arguments: [],
      typeArguments: { type: 'TSTypeParameterInstantiation', params },
    })?.params).toBe(params)
    expect(getCallTypeArguments({
      type: 'CallExpression',
      callee: { type: 'Identifier' },
      arguments: [],
      typeParameters: { type: 'TSTypeParameterInstantiation', params },
    })?.params).toBe(params)
  })

  it('identifies standard structural AST nodes', () => {
    expect(isBlockStatementNode({ type: 'BlockStatement', body: [] })).toBe(true)
    expect(isExportNamedDeclarationNode({ type: 'ExportNamedDeclaration' })).toBe(true)
    expect(isFunctionDeclarationNode({ type: 'FunctionDeclaration' })).toBe(true)
    expect(isVariableDeclarationNode({ type: 'VariableDeclaration', declarations: [] })).toBe(true)
    expect(isIdentifierNode({ type: 'Identifier', name: 'x' })).toBe(true)
    expect(isTSTypeLiteralNode({ type: 'TSTypeLiteral', members: [] })).toBe(true)
  })
})
