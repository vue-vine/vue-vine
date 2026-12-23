import type {
  CallExpression,
  Node,
  ReturnStatement,
  Statement,
  TaggedTemplateExpression,
  VariableDeclaration,
  VariableDeclarator,
} from '@babel/types'
import type {
  BabelFunctionNodeTypes,
  VineFileCtx,
  VineFnPickedInfo,
} from './types'
import {
  isBlockStatement,
  isIdentifier,
  isStringLiteral,
  VISITOR_KEYS,
} from '@babel/types'
import {
  getFunctionPickedInfos,
  getVineMacroCalleeName,
  isVineTaggedTemplateString,
} from './babel-helpers/ast'
import { VINE_MACROS } from './constants'

export interface MacroCallRecord {
  node: CallExpression
  calleeName: string
  isBareCall: boolean
  parentVarDecl?: VariableDeclaration
  parentVarDeclarator?: VariableDeclarator
}

export interface CustomElementRegistration {
  tagName: string
  componentFnName: string
}

export type BaseCountingMacroName
  = | 'vineStyle'
    | 'vineEmits'
    | 'vineSlots'
    | 'vineExpose'
    | 'vineOptions'
    | 'vineCustomElement'
    | 'vineValidators'

export interface VineCompFnAstCollection {
  fnDeclNode: Node
  fnItselfNode: BabelFunctionNodeTypes
  vineTemplateStrings: TaggedTemplateExpression[]
  templateReturn?: ReturnStatement
  templateStringNode?: TaggedTemplateExpression
  macroCallStmts: Set<Statement>
  vinePropCalls: MacroCallRecord[]
  vineModelCalls: MacroCallRecord[]
  countingMacros: Record<BaseCountingMacroName, MacroCallRecord[]>
  useTemplateRefCalls: CallExpression[]
}

export interface VineFileAstCollection {
  outsideMacroCalls: CallExpression[]
  customElementRegistrations: CustomElementRegistration[]
  fnDeclInfos: Map<Node, VineFnPickedInfo[]>
  compFnCollections: Map<Node, VineCompFnAstCollection>
}

const VINE_MACROS_SET = new Set<string>(VINE_MACROS)

// Type-only child keys and node types that can never contain runtime
// CallExpression, TaggedTemplateExpression, or ReturnStatement nodes.
const SKIP_KEYS = new Set([
  'typeAnnotation',
  'typeParameters',
  'typeArguments',
  'returnType',
  'superTypeParameters',
  'implements',
])

const SKIP_NODE_TYPES = new Set([
  'TSInterfaceDeclaration',
  'TSTypeAliasDeclaration',
  'TSTypeAnnotation',
  'TSTypeParameterDeclaration',
  'TSTypeParameterInstantiation',
])

// Pre-filter Babel VISITOR_KEYS once at module load to skip type-only keys without per-node Set lookups
const FILTERED_VISITOR_KEYS: Record<string, string[]> = Object.create(null)
for (const type of Object.keys(VISITOR_KEYS)) {
  if (SKIP_NODE_TYPES.has(type)) {
    FILTERED_VISITOR_KEYS[type] = []
    continue
  }
  FILTERED_VISITOR_KEYS[type] = VISITOR_KEYS[type].filter(key => !SKIP_KEYS.has(key))
}

const fileAstCollectionCache = new WeakMap<VineFileCtx, VineFileAstCollection>()

function createEmptyCompFnCollection(
  fnDeclNode: Node,
  fnItselfNode: BabelFunctionNodeTypes,
): VineCompFnAstCollection {
  return {
    fnDeclNode,
    fnItselfNode,
    vineTemplateStrings: [],
    macroCallStmts: new Set(),
    vinePropCalls: [],
    vineModelCalls: [],
    countingMacros: {
      vineStyle: [],
      vineEmits: [],
      vineSlots: [],
      vineExpose: [],
      vineOptions: [],
      vineCustomElement: [],
      vineValidators: [],
    },
    useTemplateRefCalls: [],
  }
}

export function getCompFnAstCollection(
  vineFileCtx: VineFileCtx,
  fnItselfNode: Node | undefined,
): VineCompFnAstCollection | undefined {
  if (!fnItselfNode) {
    return undefined
  }
  return fileAstCollectionCache.get(vineFileCtx)?.compFnCollections.get(fnItselfNode)
}

export function getOrCollectFileAst(
  vineFileCtx: VineFileCtx,
  vineCompFnDecls: Node[],
): VineFileAstCollection {
  const cached = fileAstCollectionCache.get(vineFileCtx)
  if (cached) {
    return cached
  }

  const outsideMacroCalls: CallExpression[] = []
  const customElementRegistrations: CustomElementRegistration[] = []
  const fnDeclInfos = new Map<Node, VineFnPickedInfo[]>()
  const compFnCollections = new Map<Node, VineCompFnAstCollection>()

  const vineCompFnDeclSet = new Set<Node>(vineCompFnDecls)
  for (const decl of vineCompFnDecls) {
    const pickedInfos = getFunctionPickedInfos(decl)
    fnDeclInfos.set(decl, pickedInfos)
    for (const info of pickedInfos) {
      if (info.fnItselfNode) {
        compFnCollections.set(
          info.fnItselfNode,
          createEmptyCompFnCollection(info.fnDeclNode, info.fnItselfNode),
        )
      }
    }
  }

  // Mutable traversal state (zero-allocation stacks)
  let inVineCompFnDecl = false
  let currentFnCol: VineCompFnAstCollection | null = null
  let currentBodyStmt: Statement | null = null
  let varDeclStack: VariableDeclaration[] = []
  let varDeclaratorStack: VariableDeclarator[] = []

  function walk(node: Node, parent: Node | null): void {
    const type = node.type
    if (SKIP_NODE_TYPES.has(type)) {
      return
    }

    // Check if entering one of the target Vine component functions (only needed before entering one)
    if (inVineCompFnDecl && !currentFnCol) {
      const matchedFnCol = compFnCollections.get(node)
      if (matchedFnCol) {
        const prevFnCol = currentFnCol
        const prevBodyStmt = currentBodyStmt
        const prevVarDeclStack = varDeclStack
        const prevVarDeclaratorStack = varDeclaratorStack
        varDeclStack = []
        varDeclaratorStack = []

        currentFnCol = matchedFnCol
        currentBodyStmt = null

        const fnNode = node as BabelFunctionNodeTypes
        // Walk params (e.g. default parameter expressions could theoretically exist)
        for (const param of fnNode.params) {
          walk(param, fnNode)
        }
        // Walk body, tracking top-level body statements for macroCallStmts
        if (isBlockStatement(fnNode.body)) {
          for (const stmt of fnNode.body.body) {
            currentBodyStmt = stmt
            walk(stmt, fnNode.body)
          }
          currentBodyStmt = null
        }
        else {
          walk(fnNode.body, fnNode)
        }

        currentFnCol = prevFnCol
        currentBodyStmt = prevBodyStmt
        varDeclStack = prevVarDeclStack
        varDeclaratorStack = prevVarDeclaratorStack
        return
      }
    }

    // Track enclosing VariableDeclaration / VariableDeclarator inside current component
    let pushedVarDecl = false
    let pushedVarDeclarator = false
    if (currentFnCol) {
      if (type === 'VariableDeclaration') {
        varDeclStack.push(node as VariableDeclaration)
        pushedVarDecl = true
      }
      else if (type === 'VariableDeclarator') {
        varDeclaratorStack.push(node as VariableDeclarator)
        pushedVarDeclarator = true
      }
      else if (type === 'ReturnStatement') {
        const ret = node as ReturnStatement
        currentFnCol.templateReturn = ret
        if (isVineTaggedTemplateString(ret.argument)) {
          currentFnCol.templateStringNode = ret.argument
        }
      }
      else if (type === 'TaggedTemplateExpression' && isVineTaggedTemplateString(node)) {
        currentFnCol.vineTemplateStrings.push(node)
      }
    }

    if (type === 'CallExpression') {
      const callNode = node as CallExpression
      const calleeName = getVineMacroCalleeName(callNode)
      if (calleeName) {
        if (VINE_MACROS_SET.has(calleeName)) {
          if (!inVineCompFnDecl) {
            outsideMacroCalls.push(callNode)
          }
          else if (currentFnCol) {
            if (currentBodyStmt) {
              currentFnCol.macroCallStmts.add(currentBodyStmt)
            }
            const record: MacroCallRecord = {
              node: callNode,
              calleeName,
              isBareCall: parent?.type === 'ExpressionStatement',
              parentVarDecl: varDeclStack[varDeclStack.length - 1],
              parentVarDeclarator: varDeclaratorStack[varDeclaratorStack.length - 1],
            }
            const dotIdx = calleeName.indexOf('.')
            const baseName = dotIdx === -1 ? calleeName : calleeName.slice(0, dotIdx)
            if (baseName === 'vineProp') {
              currentFnCol.vinePropCalls.push(record)
            }
            else if (baseName === 'vineModel') {
              currentFnCol.vineModelCalls.push(record)
            }
            else if (baseName in currentFnCol.countingMacros) {
              currentFnCol.countingMacros[baseName as BaseCountingMacroName].push(record)
            }
          }
        }
        else if (currentFnCol && calleeName === 'useTemplateRef') {
          currentFnCol.useTemplateRefCalls.push(callNode)
        }
        else if (
          calleeName === 'customElements.define'
          && callNode.arguments.length >= 2
          && isStringLiteral(callNode.arguments[0])
          && isIdentifier(callNode.arguments[1])
        ) {
          customElementRegistrations.push({
            tagName: callNode.arguments[0].value,
            componentFnName: callNode.arguments[1].name,
          })
        }
      }
    }

    // Recurse into children using pre-filtered Babel VISITOR_KEYS
    const keys = FILTERED_VISITOR_KEYS[type]
    if (keys) {
      for (let i = 0; i < keys.length; i++) {
        const child = (node as any)[keys[i]]
        if (!child) {
          continue
        }
        if (Array.isArray(child)) {
          for (let j = 0; j < child.length; j++) {
            const item = child[j]
            if (item && item.type !== undefined) {
              walk(item, node)
            }
          }
        }
        else if (child.type !== undefined) {
          walk(child, node)
        }
      }
    }

    if (pushedVarDecl) {
      varDeclStack.pop()
    }
    if (pushedVarDeclarator) {
      varDeclaratorStack.pop()
    }
  }

  // Single top-level pass over program.body
  const body = vineFileCtx.root.program.body
  for (let i = 0; i < body.length; i++) {
    const stmt = body[i]
    const isCompFnDecl = vineCompFnDeclSet.has(stmt)
    inVineCompFnDecl = isCompFnDecl
    walk(stmt, vineFileCtx.root.program)
    inVineCompFnDecl = false
  }

  const collection: VineFileAstCollection = {
    outsideMacroCalls,
    customElementRegistrations,
    fnDeclInfos,
    compFnCollections,
  }
  fileAstCollectionCache.set(vineFileCtx, collection)
  return collection
}
