import type { ParseResult } from '@babel/parser'
import type {
  ExportNamedDeclaration,
  File,
  ImportDeclaration,
  Node,
  ReturnStatement,
  TaggedTemplateExpression,
} from '@babel/types'
import type {
  BabelFunctionNodeTypes,
  BabelFunctionParams,
  VineBabelRoot,
  VineFnPickedInfo,
} from '../types'
import {
  isArrowFunctionExpression,
  isBlockStatement,
  isExportDefaultDeclaration,
  isExportNamedDeclaration,
  isFunctionDeclaration,
  isFunctionExpression,
  isIdentifier,
  isImportDeclaration,
  isMemberExpression,
  isNode,
  isReturnStatement,
  isTaggedTemplateExpression,
  isVariableDeclaration,
  traverse,
} from '@babel/types'

export * from './macros'
export * from './ts-type'

export function isVineCompFnDecl(target: Node): boolean {
  if (
    (
      isExportNamedDeclaration(target)
      || isExportDefaultDeclaration(target)
    ) && target.declaration
  ) {
    target = target.declaration
  }

  if (isBabelFunctionTypes(target)) {
    return checkFunctionReturnsVineTemplate(target)
  }

  if (isVariableDeclaration(target)) {
    const declValue = target.declarations[0].init
    if (!declValue || !isBabelFunctionTypes(declValue)) {
      return false
    }
    return checkFunctionReturnsVineTemplate(declValue)
  }

  return false
}

export function findVineCompFnDecls(root: VineBabelRoot): Node[] {
  const vineFnComps: Node[] = []
  for (const stmt of root.program.body) {
    if (isVineCompFnDecl(stmt)) {
      vineFnComps.push(stmt)
    }
  }
  return vineFnComps
}

export function isBabelFunctionTypes(node: Node): node is BabelFunctionNodeTypes {
  return (
    isFunctionDeclaration(node)
    || isFunctionExpression(node)
    || isArrowFunctionExpression(node)
  )
}

export function isDescendant(node: Node, potentialDescendant: Node): boolean {
  const stack: Node[] = [node]

  while (stack.length) {
    const currentNode = stack.pop() as Node

    if (currentNode === potentialDescendant) {
      return true
    }

    const children = Object.values(currentNode)
      .filter((child): child is Node | Node[] => Array.isArray(child) ? child.every(isNode) : isNode(child))

    for (const child of children) {
      if (Array.isArray(child)) {
        stack.push(...child)
      }
      else {
        stack.push(child)
      }
    }
  }

  return false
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

function checkFunctionReturnsVineTemplate(fn: BabelFunctionNodeTypes): boolean {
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

export function isTagTemplateStringContainsInterpolation(tagTmplNode: TaggedTemplateExpression): boolean {
  return tagTmplNode.quasi.expressions.length > 0
}

export function getFunctionParams(fnItselfNode: BabelFunctionNodeTypes): BabelFunctionParams {
  const params: BabelFunctionParams = []
  if (isFunctionDeclaration(fnItselfNode)) {
    params.push(...fnItselfNode.params)
  }
  else if (
    isFunctionExpression(fnItselfNode)
    || isArrowFunctionExpression(fnItselfNode)
  ) {
    params.push(...fnItselfNode.params)
  }
  return params
}

export function getFunctionPickedInfos(fnDecl: Node): VineFnPickedInfo[] {
  const pickedInfo: Array<{
    fnDeclNode: Node
    fnItselfNode: BabelFunctionNodeTypes
    fnName: string
  }> = []

  let target = fnDecl
  const isExportDefault = isExportDefaultDeclaration(fnDecl)
  if ((
    isExportNamedDeclaration(target)
    || isExportDefaultDeclaration(target)
  ) && target.declaration) {
    target = target.declaration
  }

  if (isVariableDeclaration(target)) {
    target.declarations.forEach(
      (decl) => {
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
      },
    )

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
  traverse(node, (descendant) => {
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

export function getImportStatements(root: ParseResult<File>): ImportDeclaration[] {
  const importStmts: ImportDeclaration[] = []
  for (const stmt of root.program.body) {
    if (isImportDeclaration(stmt)) {
      importStmts.push(stmt)
    }
  }
  return importStmts
}

export function findAllExportNamedDeclarations(root: ParseResult<File>): ExportNamedDeclaration[] {
  const exportNamedDeclarations: ExportNamedDeclaration[] = []
  for (const stmt of root.program.body) {
    if (isExportNamedDeclaration(stmt)) {
      exportNamedDeclarations.push(stmt)
    }
  }

  return exportNamedDeclarations
}

export function fineAllExplicitExports(exportNamedDeclarations: ExportNamedDeclaration[]): string[] {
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
