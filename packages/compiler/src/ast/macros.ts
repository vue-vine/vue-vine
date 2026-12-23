import type {
  Nil,
  VINE_MACRO_NAMES,
} from '../types'
import type {
  CallExpression,
  Node,
  TSType,
} from './types'
import {
  VINE_MACROS,
  VUE_REACTIVITY_APIS,
} from '../constants'
import {
  isCallExpression,
  isIdentifier,
  isMemberExpression,
} from './guards'
import { isCallOf } from './ts-type'
import { _breakableTraverse, exitTraverse } from './walk'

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

export function isVineMacroCallExpression(node: Node): node is CallExpression {
  if (isCallExpression(node)) {
    const calleeName = getVineMacroCalleeName(node)
    return VINE_MACROS_SET.has(calleeName)
  }
  return false
}

export function getVinePropCallTypeParams(node: CallExpression): TSType | undefined {
  // Restrict `vineProp` to a single type parameter
  return node.typeArguments?.params?.[0]
}

/**
 * Check if a call node belongs to a certain category of Vine macro.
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
