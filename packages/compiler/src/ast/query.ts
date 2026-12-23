import type { VineFnPickedInfo } from '../types'
import type {
  Comment,
  ExportNamedDeclaration,
  FunctionNode,
  FunctionParams,
  ImportDeclaration,
  Node,
  ReturnStatement,
  TaggedTemplateExpression,
  TemplateElement,
  VineAstRoot,
} from './types'
import {
  isArrowFunctionExpression,
  isBlockStatement,
  isExportDefaultDeclaration,
  isExportNamedDeclaration,
  isFunctionDeclaration,
  isFunctionExpression,
  isFunctionNode,
  isIdentifier,
  isImportDeclaration,
  isMemberExpression,
  isReturnStatement,
  isTaggedTemplateExpression,
  isVariableDeclaration,
} from './guards'
import { traverseAst } from './walk'

const WHITESPACE_ONLY_REGEXP = /^\s*$/

/**
 * Get the `[start, end]` character offsets of a `TemplateElement`'s inner content,
 * excluding template delimiters (backticks `` ` ``, `${`, and `}`).
 * Works with ESTree / oxc-parser `TemplateElement` nodes (whose `start`/`end` include delimiters).
 */
export function getTemplateElementContentRange(
  quasi: TemplateElement,
): [number, number] {
  const rawLen = quasi.value.raw.length
  const spanLen = quasi.end - quasi.start
  if (spanLen === rawLen) {
    return [quasi.start, quasi.end]
  }
  const contentStart = quasi.start + 1
  const contentEnd = quasi.end - (quasi.tail ? 1 : 2)
  return [contentStart, contentEnd]
}

/**
 * Find all leading block comments (`/* ... *\/`) immediately preceding `nodeStart`
 * (separated only by whitespace) from oxc-parser's flat `comments` array.
 */
export function getLeadingBlockComments(
  comments: readonly Comment[] | undefined,
  source: string,
  nodeStart: number,
): Comment[] {
  if (!comments || comments.length === 0) {
    return []
  }

  // Binary search for the last comment ending at or before `nodeStart`
  let low = 0
  let high = comments.length - 1
  let lastIdx = -1
  while (low <= high) {
    const mid = (low + high) >> 1
    if (comments[mid].end <= nodeStart) {
      lastIdx = mid
      low = mid + 1
    }
    else {
      high = mid - 1
    }
  }

  if (lastIdx === -1) {
    return []
  }

  // Walk backwards while comments are adjacent (only whitespace between them and the node)
  const leading: Comment[] = []
  let cursor = nodeStart
  for (let i = lastIdx; i >= 0; i--) {
    const comment = comments[i]
    const gap = source.slice(comment.end, cursor)
    if (!WHITESPACE_ONLY_REGEXP.test(gap)) {
      break
    }
    if (comment.type === 'Block') {
      leading.push(comment)
    }
    cursor = comment.start
  }

  leading.reverse()
  return leading
}

export function isVineVaporTaggedTemplateString(node: TaggedTemplateExpression): boolean {
  return (
    isMemberExpression(node.tag)
    && isIdentifier(node.tag.object)
    && node.tag.object.name === 'vine'
    && isIdentifier(node.tag.property)
    && node.tag.property.name === 'vapor'
  )
}

export function isVineTaggedTemplateString(node: Node | null | undefined): node is TaggedTemplateExpression {
  if (!node || !isTaggedTemplateExpression(node)) {
    return false
  }

  // vine`...` or vine.vapor`...`
  if (isIdentifier(node.tag) && node.tag.name === 'vine') {
    return true
  }
  if (isVineVaporTaggedTemplateString(node)) {
    return true
  }
  return false
}

function checkFunctionReturnsVineTemplate(fn: FunctionNode): boolean {
  if (isFunctionDeclaration(fn) || isFunctionExpression(fn)) {
    const returnStmt = fn.body?.body.find(node => isReturnStatement(node))
    if (!returnStmt) {
      return false
    }
    return !!(returnStmt.argument && isVineTaggedTemplateString(returnStmt.argument))
  }

  if (isArrowFunctionExpression(fn)) {
    const arrowFnReturns = (
      isBlockStatement(fn.body)
        ? fn.body.body.find(node => isReturnStatement(node))
        : fn.body
    )
    if (isReturnStatement(arrowFnReturns)) {
      return !!(arrowFnReturns.argument && isVineTaggedTemplateString(arrowFnReturns.argument))
    }
    return isVineTaggedTemplateString(arrowFnReturns)
  }

  return false
}

export function isVineCompFnDecl(target: Node): boolean {
  if (
    (
      isExportNamedDeclaration(target)
      || isExportDefaultDeclaration(target)
    ) && target.declaration
  ) {
    target = target.declaration
  }

  if (isFunctionNode(target)) {
    return checkFunctionReturnsVineTemplate(target)
  }

  if (isVariableDeclaration(target)) {
    const declValue = target.declarations[0]?.init
    if (!declValue || !isFunctionNode(declValue)) {
      return false
    }
    return checkFunctionReturnsVineTemplate(declValue)
  }

  return false
}

export function findVineCompFnDecls(root: VineAstRoot): Node[] {
  const vineFnComps: Node[] = []
  for (const stmt of root.program.body) {
    if (isVineCompFnDecl(stmt)) {
      vineFnComps.push(stmt)
    }
  }
  return vineFnComps
}

export function isDescendant(node: Node, potentialDescendant: Node): boolean {
  let found = false
  traverseAst(node, (current) => {
    if (current === potentialDescendant) {
      found = true
    }
  })
  return found
}

export function isTagTemplateStringContainsInterpolation(tagTmplNode: TaggedTemplateExpression): boolean {
  return tagTmplNode.quasi.expressions.length > 0
}

export function getFunctionParams(fnItselfNode: FunctionNode): FunctionParams {
  return [...fnItselfNode.params]
}

export function getFunctionPickedInfos(fnDecl: Node): VineFnPickedInfo[] {
  const pickedInfo: VineFnPickedInfo[] = []

  let target = fnDecl
  const isExportDefault = isExportDefaultDeclaration(fnDecl)
  if ((
    isExportNamedDeclaration(target)
    || isExportDefaultDeclaration(target)
  ) && target.declaration) {
    target = target.declaration
  }

  if (isVariableDeclaration(target)) {
    for (const decl of target.declarations) {
      if (
        (
          isFunctionExpression(decl.init)
          || isArrowFunctionExpression(decl.init)
        )
        && isIdentifier(decl.id)
      ) {
        pickedInfo.push({
          fnDeclNode: fnDecl,
          fnItselfNode: decl.init,
          fnName: decl.id.name,
        })
      }
    }

    return pickedInfo
  }

  if (isFunctionDeclaration(target)) {
    pickedInfo.push({
      fnDeclNode: fnDecl,
      fnItselfNode: target,
      fnName: target.id?.name ?? '',
    })
  }

  if (isFunctionExpression(target) || isArrowFunctionExpression(target)) {
    pickedInfo.push({
      fnDeclNode: fnDecl,
      fnItselfNode: target,
      fnName: isExportDefault ? (isArrowFunctionExpression(target) ? 'default' : '') : '',
    })
  }

  return pickedInfo
}

export function findVineTagTemplateStringReturn(node: Node): {
  templateReturn: ReturnStatement | undefined
  templateStringNode: TaggedTemplateExpression | undefined
} {
  let templateReturn: ReturnStatement | undefined
  let templateStringNode: TaggedTemplateExpression | undefined
  traverseAst(node, (descendant) => {
    if (isReturnStatement(descendant)) {
      templateReturn = descendant

      if (isVineTaggedTemplateString(descendant.argument)) {
        templateStringNode = descendant.argument
      }
    }
  })
  return {
    templateReturn,
    templateStringNode,
  }
}

export function getImportStatements(root: VineAstRoot): ImportDeclaration[] {
  const importStmts: ImportDeclaration[] = []
  for (const stmt of root.program.body) {
    if (isImportDeclaration(stmt)) {
      importStmts.push(stmt)
    }
  }
  return importStmts
}

export function findAllExportNamedDeclarations(root: VineAstRoot): ExportNamedDeclaration[] {
  const exportNamedDeclarations: ExportNamedDeclaration[] = []
  for (const stmt of root.program.body) {
    if (isExportNamedDeclaration(stmt)) {
      exportNamedDeclarations.push(stmt)
    }
  }
  return exportNamedDeclarations
}

export function findAllExplicitExports(exportNamedDeclarations: ExportNamedDeclaration[]): string[] {
  const explicitExports: string[] = []
  for (const exportDecl of exportNamedDeclarations) {
    for (const specifier of exportDecl.specifiers) {
      if (isIdentifier(specifier.exported)) {
        explicitExports.push(specifier.exported.name)
      }
    }
  }
  return explicitExports
}
