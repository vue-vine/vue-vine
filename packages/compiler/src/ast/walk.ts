import type { Node, VineAstRoot } from './types'
import { visitorKeys } from 'oxc-parser'

export interface AstWalkContext {
  skip: () => void
}

export interface AstWalkVisitor {
  enter?: (this: AstWalkContext, node: Node, parent: Node | null) => void
  leave?: (this: AstWalkContext, node: Node, parent: Node | null) => void
}

export interface TraverseAncestor {
  node: Node
}

export type TraverseHandler = (node: Node, ancestors: TraverseAncestor[]) => void

export class ExitTraverseError extends Error {
  constructor() {
    super('ExitTraverse')
  }
}

export const exitTraverse: ExitTraverseError = new ExitTraverseError()

export function walkAst(
  root: Node,
  visitor: AstWalkVisitor,
): void {
  let shouldSkip = false
  const ctx: AstWalkContext = {
    skip() {
      shouldSkip = true
    },
  }

  function visit(node: Node, parent: Node | null): void {
    shouldSkip = false
    visitor.enter?.call(ctx, node, parent)

    if (!shouldSkip) {
      const keys = visitorKeys[node.type]
      if (keys) {
        for (let i = 0; i < keys.length; i++) {
          const child = (node as unknown as Record<string, unknown>)[keys[i]]
          if (!child) {
            continue
          }
          if (Array.isArray(child)) {
            for (let j = 0; j < child.length; j++) {
              const item = child[j]
              if (item && typeof item === 'object' && typeof (item as Node).type === 'string') {
                visit(item as Node, node)
              }
            }
          }
          else if (typeof child === 'object' && typeof (child as Node).type === 'string') {
            visit(child as Node, node)
          }
        }
      }
    }

    visitor.leave?.call(ctx, node, parent)
  }

  visit(root, null)
}

export function traverseAst(
  root: Node,
  enter: (node: Node, parent: Node | null) => void,
): void {
  walkAst(root, { enter })
}

export function _breakableTraverse(
  root: Node | VineAstRoot,
  handler: TraverseHandler,
): void {
  const startNode: Node = 'program' in root ? root.program : root
  const ancestors: TraverseAncestor[] = []
  try {
    walkAst(startNode, {
      enter(node) {
        handler(node, ancestors)
        ancestors.push({ node })
      },
      leave() {
        ancestors.pop()
      },
    })
  }
  catch (e) {
    if (e instanceof ExitTraverseError) {
      return
    }
    throw e
  }
}
