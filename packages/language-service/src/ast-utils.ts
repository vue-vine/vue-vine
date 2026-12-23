/**
 * Structural AST node interfaces and helpers decoupled from `@babel/types`.
 * Compatible with both Babel AST and ESTree / oxc-parser AST nodes.
 */

export interface AstCommentLike {
  start?: number | null
  end?: number | null
  value?: string
}

export interface AstNodeLike {
  type: string
  start?: number | null
  end?: number | null
  leadingComments?: ReadonlyArray<AstCommentLike> | null
}

export interface AstIdentifierLike extends AstNodeLike {
  type: 'Identifier'
  name: string
}

export interface AstStringLiteralLike extends AstNodeLike {
  type: 'StringLiteral' | 'Literal'
  value: string
}

export interface AstBlockStatementLike extends AstNodeLike {
  type: 'BlockStatement'
  body: ReadonlyArray<AstNodeLike>
}

export interface AstFunctionNodeLike extends AstNodeLike {
  type: 'FunctionDeclaration' | 'FunctionExpression' | 'ArrowFunctionExpression'
  id?: AstIdentifierLike | null
  body?: AstNodeLike | null
}

export interface AstVariableDeclaratorLike extends AstNodeLike {
  id: AstNodeLike
  init?: AstNodeLike | null
}

export interface AstVariableDeclarationLike extends AstNodeLike {
  type: 'VariableDeclaration'
  declarations: ReadonlyArray<AstVariableDeclaratorLike>
}

export interface AstExportNamedDeclarationLike extends AstNodeLike {
  type: 'ExportNamedDeclaration'
  declaration?: AstNodeLike | null
}

export interface AstTypeParameterInstantiationLike extends AstNodeLike {
  params: ReadonlyArray<AstNodeLike>
}

export interface AstCallExpressionLike extends AstNodeLike {
  type: 'CallExpression'
  callee: AstNodeLike
  arguments: ReadonlyArray<AstNodeLike>
  typeArguments?: AstTypeParameterInstantiationLike | null
  typeParameters?: AstTypeParameterInstantiationLike | null
}

export interface AstTypeMemberLike extends AstNodeLike {
  key?: AstNodeLike | null
}

export interface AstTSTypeLiteralLike extends AstNodeLike {
  type: 'TSTypeLiteral'
  members: ReadonlyArray<AstTypeMemberLike>
}

function isAstNode(node: unknown): node is AstNodeLike {
  return typeof node === 'object' && node !== null && typeof (node as AstNodeLike).type === 'string'
}

export function isBlockStatementNode(node: unknown): node is AstBlockStatementLike {
  return isAstNode(node) && node.type === 'BlockStatement'
}

export function isExportNamedDeclarationNode(node: unknown): node is AstExportNamedDeclarationLike {
  return isAstNode(node) && node.type === 'ExportNamedDeclaration'
}

export function isFunctionDeclarationNode(
  node: unknown,
): node is AstFunctionNodeLike & { type: 'FunctionDeclaration' } {
  return isAstNode(node) && node.type === 'FunctionDeclaration'
}

export function isVariableDeclarationNode(node: unknown): node is AstVariableDeclarationLike {
  return isAstNode(node) && node.type === 'VariableDeclaration'
}

export function isIdentifierNode(node: unknown): node is AstIdentifierLike {
  return isAstNode(node) && node.type === 'Identifier'
}

export function isStringLiteralNode(node: unknown): node is AstStringLiteralLike {
  if (!isAstNode(node)) {
    return false
  }
  return (
    (node.type === 'StringLiteral' || node.type === 'Literal')
    && typeof (node as { value?: unknown }).value === 'string'
  )
}

export function isTSTypeLiteralNode(node: unknown): node is AstTSTypeLiteralLike {
  return isAstNode(node) && node.type === 'TSTypeLiteral'
}

export function getCallTypeArguments(
  call: AstCallExpressionLike,
): AstTypeParameterInstantiationLike | undefined {
  return call.typeArguments ?? call.typeParameters ?? undefined
}

export interface AstTemplateElementLike extends AstNodeLike {
  value: { raw: string, cooked?: string | null }
  tail?: boolean
}

/**
 * Get the `[start, end]` character offsets of a `TemplateElement`'s inner content,
 * excluding template delimiters (backticks `` ` ``, `${`, and `}`).
 * Compatible with both Babel (delimiters excluded) and ESTree / oxc-parser (delimiters included).
 */
export function getTemplateElementContentRange(
  quasi: AstTemplateElementLike,
): [number, number] {
  const start = quasi.start!
  const end = quasi.end!
  const rawLen = quasi.value.raw.length
  if (end - start === rawLen) {
    return [start, end]
  }
  return [start + 1, end - (quasi.tail ? 1 : 2)]
}

const WHITESPACE_CHAR_REGEXP = /\s/

/**
 * Get the start offset of the first statement inside a block statement,
 * accounting for leading JSDoc / comments before that statement.
 */
export function getFirstStatementStartOffset(
  body: AstBlockStatementLike,
  source?: string,
): number {
  const firstStmt = body.body.find(
    stmt => !(stmt.type === 'ExpressionStatement' && 'directive' in stmt && Boolean((stmt as { directive?: string }).directive)),
  ) ?? body.body[0]
  let blockStartPos = firstStmt.start!

  if (firstStmt.leadingComments?.length) {
    const firstCommentStart = firstStmt.leadingComments[0].start
    if (firstCommentStart != null && firstCommentStart < blockStartPos) {
      blockStartPos = firstCommentStart
    }
    return blockStartPos
  }

  // Fallback for ESTree / oxc-parser ASTs that do not attach `leadingComments` on nodes:
  // check if there is a comment between `{` and `firstStmt.start`.
  if (source != null && body.start != null) {
    let i = body.start + 1
    while (i < blockStartPos && WHITESPACE_CHAR_REGEXP.test(source[i])) {
      i++
    }
    if (
      i + 1 < blockStartPos
      && source[i] === '/'
      && (source[i + 1] === '/' || source[i + 1] === '*')
    ) {
      return i
    }
  }

  return blockStartPos
}

function skipQuotedString(source: string, start: number, end: number, quote: string): number {
  let i = start + 1
  while (i < end) {
    const ch = source[i]
    if (ch === '\\') {
      i += 2
      continue
    }
    if (ch === quote) {
      return i + 1
    }
    i++
  }
  return end
}

function skipLineComment(source: string, start: number, end: number): number {
  let i = start + 2
  while (i < end && source[i] !== '\n') {
    i++
  }
  return i < end ? i + 1 : end
}

function skipBlockComment(source: string, start: number, end: number): number {
  let i = start + 2
  while (i + 1 < end) {
    if (source[i] === '*' && source[i + 1] === '/') {
      return i + 2
    }
    i++
  }
  return end
}

function skipTemplateLiteral(source: string, start: number, end: number): number {
  let i = start + 1
  while (i < end) {
    const ch = source[i]
    if (ch === '\\') {
      i += 2
      continue
    }
    if (ch === '`') {
      return i + 1
    }
    if (ch === '$' && i + 1 < end && source[i + 1] === '{') {
      i = skipTemplateExpression(source, i + 2, end)
      continue
    }
    i++
  }
  return end
}

function skipTemplateExpression(source: string, start: number, end: number): number {
  let i = start
  let braceDepth = 1
  while (i < end && braceDepth > 0) {
    const ch = source[i]
    if (ch === '/' && i + 1 < end) {
      if (source[i + 1] === '/') {
        i = skipLineComment(source, i, end)
        continue
      }
      if (source[i + 1] === '*') {
        i = skipBlockComment(source, i, end)
        continue
      }
    }
    if (ch === '\'' || ch === '"') {
      i = skipQuotedString(source, i, end, ch)
      continue
    }
    if (ch === '`') {
      i = skipTemplateLiteral(source, i, end)
      continue
    }
    if (ch === '{') {
      braceDepth++
    }
    else if (ch === '}') {
      braceDepth--
    }
    i++
  }
  return i
}

/**
 * Scan source text from a function node's header to locate the opening `(`
 * of its parameter list, skipping comments, strings, template literals,
 * and generic type parameter lists (`<...>`).
 */
export function findFnDeclLeftParenIndex(
  node: AstFunctionNodeLike,
  source: string,
): number {
  const startOffset = (
    (node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression')
    && node.id?.end != null
  )
    ? node.id.end
    : (node.start ?? 0)
  const endOffset = Math.min(node.end ?? source.length, source.length)

  let i = startOffset
  let angleDepth = 0

  while (i < endOffset) {
    const ch = source[i]

    if (ch === '/' && i + 1 < endOffset) {
      if (source[i + 1] === '/') {
        i = skipLineComment(source, i, endOffset)
        continue
      }
      if (source[i + 1] === '*') {
        i = skipBlockComment(source, i, endOffset)
        continue
      }
    }

    if (ch === '\'' || ch === '"') {
      i = skipQuotedString(source, i, endOffset, ch)
      continue
    }

    if (ch === '`') {
      i = skipTemplateLiteral(source, i, endOffset)
      continue
    }

    // Do not treat `=>` inside generic type parameters as a closing `>`.
    // At top level (`angleDepth === 0`), hitting `=>` means no parameter `(`.
    if (ch === '=' && i + 1 < endOffset && source[i + 1] === '>') {
      if (angleDepth === 0) {
        return Number.NaN
      }
      i += 2
      continue
    }

    if (ch === '<') {
      angleDepth++
      i++
      continue
    }

    if (ch === '>') {
      if (angleDepth > 0) {
        angleDepth--
      }
      i++
      continue
    }

    if (angleDepth === 0) {
      if (ch === '(') {
        return i
      }
      if (ch === '{') {
        return Number.NaN
      }
    }

    i++
  }

  return Number.NaN
}
