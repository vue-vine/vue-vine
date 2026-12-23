import type {
  CallExpression,
  Identifier,
  Node,
  TSType,
  VariableDeclarator,
} from '@babel/types'
import type {
  BabelFunctionNodeTypes,
  Nil,
  VINE_MACRO_NAMES,
  VinePropMacroInfo,
} from '../types'
import {
  isCallExpression,
  isIdentifier,
  isMemberExpression,
  isVariableDeclaration,
  isVariableDeclarator,
  traverse,
} from '@babel/types'
import {
  VINE_MACROS,
  VUE_REACTIVITY_APIS,
} from '../constants'
import { _breakableTraverse, exitTraverse } from '../utils'
import { isCallOf } from './ts-type'

const VINE_MACROS_SET = new Set<string>(VINE_MACROS)
const VUE_REACTIVITY_APIS_SET = new Set<string>(VUE_REACTIVITY_APIS)

function buildMemberPath(node: Node): string {
  if (isIdentifier(node)) {
    return node.name
  }
  if (isMemberExpression(node)) {
    const objPath = buildMemberPath(node.object)
    if (isIdentifier(node.property)) {
      return `${objPath}.${node.property.name}`
    }
  }
  return ''
}

export function isVineMacroCallExpression(node: Node): node is CallExpression {
  if (isCallExpression(node)) {
    const calleeName = getVineMacroCalleeName(node)
    return VINE_MACROS_SET.has(calleeName)
  }
  return false
}

export function getVineMacroCalleeName(node: CallExpression): string {
  const callee = node.callee
  if (isIdentifier(callee)) {
    return callee.name
  }
  if (isMemberExpression(callee)) {
    return buildMemberPath(callee)
  }
  return ''
}

export function getVinePropCallTypeParams(node: CallExpression): TSType | undefined {
  // Restrict `vineProp` to a single type parameter
  return node.typeArguments?.params?.[0] as TSType | undefined
}

/**
 * Check if it belongs to a certain category of macro instead of directly checking callee name.
 * @param name - The name of the macro or an array of macro names
 */
export function isVineMacroOf(
  name: VINE_MACRO_NAMES | Array<VINE_MACRO_NAMES>,
) {
  return (node: Node | Nil): node is CallExpression => {
    if (!isCallExpression(node)) {
      return false
    }

    const macroCalleeName = getVineMacroCalleeName(node) as VINE_MACRO_NAMES
    return (
      Array.isArray(name)
        ? name.includes(macroCalleeName)
        : macroCalleeName.includes(name)
    )
  }
}

type IsVineMacroOf = (node: Node | Nil) => node is CallExpression
export const isVineProp: IsVineMacroOf = isVineMacroOf('vineProp')
export const isVineSlots: IsVineMacroOf = isVineMacroOf('vineSlots')
export const isVineEmits: IsVineMacroOf = isVineMacroOf('vineEmits')
export const isVineModel: IsVineMacroOf = isVineMacroOf('vineModel')
export const isVineStyle: IsVineMacroOf = isVineMacroOf([
  'vineStyle',
  'vineStyle.scoped',
  'vineStyle.import',
  'vineStyle.import.scoped',
])
export const isVineCustomElement: IsVineMacroOf = isVineMacroOf('vineCustomElement')
export const isVineValidators: IsVineMacroOf = isVineMacroOf('vineValidators')

export function isUseTemplateRefCall(node: Node): node is CallExpression {
  return isCallOf(node, 'useTemplateRef')
}

export function isStatementContainsVineMacroCall(node: Node): boolean {
  let result = false
  _breakableTraverse(node, (descendant) => {
    if (isVineMacroCallExpression(descendant)) {
      result = true
      throw exitTraverse
    }
  })
  return result
}

export function isVueReactivityApiCallExpression(node: Node): boolean {
  return (
    isCallExpression(node)
    && isIdentifier(node.callee)
    && VUE_REACTIVITY_APIS_SET.has(node.callee.name)
  )
}

export function getAllVinePropMacroCall(fnItselfNode: BabelFunctionNodeTypes): VinePropMacroInfo[] {
  const allVinePropMacroCalls: VinePropMacroInfo[] = []
  traverse(fnItselfNode.body, {
    enter(node, parent) {
      if (!isVineMacroOf('vineProp')(node)) {
        return
      }

      const statement = parent.find(ancestor => isVariableDeclaration(ancestor.node))
      const propVarDeclarator = parent.find(ancestor => (
        isVariableDeclarator(ancestor.node)
        && isIdentifier(ancestor.node.id)
      ))
      if (!propVarDeclarator) {
        return
      }
      const propVarIdentifier = (propVarDeclarator.node as VariableDeclarator).id as Identifier
      allVinePropMacroCalls.push({
        macroCall: node,
        identifier: propVarIdentifier,
        jsDocComments: statement
          ?.node
          .leadingComments
          ?.filter(comment => comment.type === 'CommentBlock')
          ?? [],
      })
    },
  })

  return allVinePropMacroCalls
}
