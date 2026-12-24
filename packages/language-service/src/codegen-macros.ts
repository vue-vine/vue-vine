import type { VineFileCtx, VinePropMeta } from '@vue-vine/compiler'
import type { AstCallExpressionLike, AstIdentifierLike, AstVariableDeclarationLike } from './ast-utils'
import type { CodeSegment, VineCompFn } from './shared'
import { _breakableTraverse, exitTraverse, VinePropsDefinitionBy } from '@vue-vine/compiler'
import {
  getCallTypeArguments,
  isIdentifierNode,
  isStringLiteralNode,
  isTSTypeLiteralNode,
  isVariableDeclarationNode,
} from './ast-utils'
import { FULL_FEATURES, parseCssClassNames } from './shared'

export interface MacroCodegenHost {
  readonly vineFileCtx: VineFileCtx
  currentOffset: number
  scriptUntil: (targetOffset: number) => Generator<CodeSegment>
  getOrCreateLinkedToken: (key: string, length: number) => symbol
}

/**
 * Generate vineExpose macro handling
 */
export function* generateVineExpose(
  host: MacroCodegenHost,
  vineCompFn: VineCompFn,
): Generator<CodeSegment> {
  if (!vineCompFn.expose) {
    return
  }

  const { macroCall, paramObj } = vineCompFn.expose

  // Generate expose variable
  yield* host.scriptUntil(macroCall.start!)
  yield 'const __VLS_VINE_ComponentExpose__ = '
  yield [
    host.vineFileCtx.getAstNodeContent(paramObj),
    undefined,
    paramObj.start!,
    FULL_FEATURES,
  ]
  yield ';\n'

  // Replace paramObj with variable reference
  yield* host.scriptUntil(paramObj.start!)
  yield '__VLS_VINE_ComponentExpose__'
  host.currentOffset = paramObj.end!
  yield* host.scriptUntil(macroCall.end!)
}

/**
 * Generate linked code tag for vineProp
 */
export function* generateLinkedCodeTagForVineProp(
  host: MacroCodegenHost,
  vineCompFn: VineCompFn,
  vinePropMeta: VinePropMeta,
): Generator<CodeSegment> {
  if (vineCompFn.propsDefinitionBy !== VinePropsDefinitionBy.macro) {
    return
  }
  const propsVarIdAstNode = vinePropMeta.macroDeclaredIdentifier
  if (!propsVarIdAstNode) {
    return
  }
  yield* host.scriptUntil(propsVarIdAstNode.start!)
  const token = host.getOrCreateLinkedToken(`prop:${propsVarIdAstNode.name}`, propsVarIdAstNode.name.length)
  yield ['', undefined, 0, { __linkedToken: token }]
}

/**
 * Generate linked code tag for vineSlots
 */
export function* generateLinkedCodeTagForVineSlots(
  host: MacroCodegenHost,
  macroCall: AstCallExpressionLike,
): Generator<CodeSegment> {
  const vineSlotsType = getCallTypeArguments(macroCall)?.params?.[0]
  if (!vineSlotsType || !isTSTypeLiteralNode(vineSlotsType)) {
    return
  }

  for (const member of vineSlotsType.members) {
    if (
      !member
      || (member.type !== 'TSMethodSignature' && member.type !== 'TSPropertySignature')
      || !member.key
      || !isIdentifierNode(member.key)
    ) {
      continue
    }

    yield* host.scriptUntil(member.key.start!)
    const token = host.getOrCreateLinkedToken(`slot:${member.key.name}`, member.key.name.length)
    yield ['', undefined, 0, { __linkedToken: token }]
  }
}

/**
 * Generate linked code tag for vineEmits
 */
export function* generateLinkedCodeTagForVineEmits(
  host: MacroCodegenHost,
  vineCompFn: VineCompFn,
  macroCall: AstCallExpressionLike,
  hoistRawType: boolean,
): Generator<CodeSegment> {
  const vineEmitsType = getCallTypeArguments(macroCall)?.params?.[0]
  if (!vineEmitsType || !isTSTypeLiteralNode(vineEmitsType)) {
    return
  }

  if (hoistRawType) {
    yield* host.scriptUntil(vineEmitsType.start!)
    yield `__VLS_VINE_${vineCompFn.fnName}_emits_raw__`
    host.currentOffset = vineEmitsType.end!
    return
  }

  for (const member of vineEmitsType.members) {
    if (
      !member
      || member.type !== 'TSPropertySignature'
      || !member.key
      || !isIdentifierNode(member.key)
    ) {
      continue
    }

    yield* host.scriptUntil(member.key.start!)
    const token = host.getOrCreateLinkedToken(`emit:${member.key.name}`, member.key.name.length)
    yield ['', undefined, 0, { __linkedToken: token }]
  }
}

/**
 * Generate useTemplateRef type parameters
 */
export function* generateUseTemplateRefTypeParams(
  host: MacroCodegenHost,
  call: AstCallExpressionLike,
  excludeBindings: Set<string>,
): Generator<CodeSegment> {
  const templateRefName = call.arguments[0]
  if (!isStringLiteralNode(templateRefName)) {
    return
  }
  const refName = templateRefName.value

  yield* host.scriptUntil(call.callee.end!)

  // Generate type parameter
  yield '<__VLS_TemplateRefs['
  yield [
    `'${refName}'`,
    undefined,
    templateRefName.start!,
    FULL_FEATURES,
  ]
  yield '], keyof __VLS_TemplateRefs>'

  // Skip original type parameters if present
  const typeArgs = getCallTypeArguments(call)
  if (typeArgs && typeArgs.params.length > 0) {
    host.currentOffset = typeArgs.end!
  }

  // Find and add variable declaration to excludeBindings
  _breakableTraverse(
    host.vineFileCtx.root,
    (node, ancestors) => {
      if (node === call) {
        const varDecl = ancestors.find(
          item => (
            isVariableDeclarationNode(item.node)
            && item.node.declarations.length === 1
            && isIdentifierNode(item.node.declarations[0].id)
          ),
        )?.node as (AstVariableDeclarationLike | undefined)
        if (varDecl) {
          excludeBindings.add((varDecl.declarations[0].id as AstIdentifierLike).name)
        }
        throw exitTraverse
      }
    },
  )
}

/**
 * Generate vineValidators type parameter
 */
export function* generateVineValidators(
  host: MacroCodegenHost,
  macroCall: AstCallExpressionLike,
  fnName: string,
): Generator<CodeSegment> {
  yield* host.scriptUntil(macroCall.start! + 'vineValidators'.length)
  yield '<'
  yield fnName
  yield '_Props>'
  yield* host.scriptUntil(macroCall.end!)
}

/**
 * Handle vineStyle macro argument.
 * External style imports (`vineStyle.import` / `vineStyle.import.scoped`) wrap the
 * path literal in a dynamic `import(...)` expression so TypeScript provides file path
 * autocomplete and Go-to-Definition directly on the string literal.
 */
export function* generateVineStyle(
  host: MacroCodegenHost,
  macroCall: AstCallExpressionLike,
): Generator<CodeSegment> {
  const arg = macroCall.arguments[0]
  if (!arg) {
    return
  }

  const calleeCode = host.vineFileCtx.fileMagicCode.original.slice(
    macroCall.callee.start!,
    macroCall.callee.end!,
  )
  const isExternalImport = calleeCode === 'vineStyle.import' || calleeCode === 'vineStyle.import.scoped'

  yield* host.scriptUntil(arg.start!)
  if (isExternalImport && isStringLiteralNode(arg)) {
    yield '(import('
    yield* host.scriptUntil(arg.end!)
    yield ') as unknown as string)'
    return
  }

  yield '"..."'
  host.currentOffset = arg.end!
}

/**
 * Generate style scoped classes type definition
 */
export function* generateStyleScopedClasses(
  vineFileCtx: VineFileCtx,
): Generator<CodeSegment> {
  yield '\ntype __VLS_VINE_StyleScopedClasses = {}'

  for (const styleDefines of Object.values(vineFileCtx.styleDefine)) {
    for (const { source: styleSource, range, scoped } of styleDefines) {
      if (!range || !scoped) {
        continue
      }

      const [rangeStart] = range
      const classNames = parseCssClassNames(styleSource)

      for (const { offset, text: classNameWithDot } of classNames) {
        const realOffset = rangeStart + offset
        const token = Symbol('combineToken')

        yield '\n & { '
        yield ['', undefined, realOffset, { navigation: true, __combineToken: token }]
        yield '"'
        yield [
          classNameWithDot.slice(1),
          undefined,
          realOffset + 1, // after '.'
          { __combineToken: token },
        ]
        yield '"'
        yield ['', undefined, realOffset + classNameWithDot.length, { __combineToken: token }]
        yield ': true }'
      }
    }
  }

  yield ';\n'
}
