import type { VineFileCtx, VinePropMeta } from '@vue-vine/compiler'
import type { Segment } from 'muggle-string'
import type { AstCallExpressionLike } from './ast-utils'
import type { VineCodeInformation, VineCompFn } from './shared'
import { VinePropsDefinitionBy } from '@vue-vine/compiler'
import {
  findFnDeclLeftParenIndex,
  isExportNamedDeclarationNode,
  isFunctionDeclarationNode,
  isVariableDeclarationNode,
} from './ast-utils'
import {
  canHoistEmitsRawType,
  generateContextSlots,
  generateEmitsHelperType,
  generateModelPropsType,
  generatePropsType,
  generatePropsTypeRecord,
} from './codegen-component'
import {
  generateLinkedCodeTagForVineEmits,
  generateLinkedCodeTagForVineProp,
  generateLinkedCodeTagForVineSlots,
  generateStyleScopedClasses,
  generateUseTemplateRefTypeParams,
  generateVineExpose,
  generateVineStyle,
  generateVineValidators,
} from './codegen-macros'
import { FULL_FEATURES } from './shared'

export { convertEmitToOnHandler, needsQuotes } from './codegen-component'
export {
  createSourceVirtualCode,
  createStyleEmbeddedCodes,
  createTemplateHTMLEmbeddedCodes,
} from './embedded-codes'

// ===================== Types =====================

export type CodeSegment = Segment<VineCodeInformation>

// ===================== Constants =====================

const INDENT_2 = '  '

// ===================== CodeGenerator Class =====================

/**
 * Generator-based code generator for Vue Vine virtual code.
 * Uses JavaScript generators to produce code segments in a declarative way.
 */
export class CodeGenerator {
  private offset = 0
  private linkedTokens = new Map<string, symbol>()

  constructor(
    public readonly vineFileCtx: VineFileCtx,
    public readonly snapshotContent: string,
  ) {}

  getOrCreateLinkedToken(key: string, length: number): symbol {
    if (!this.linkedTokens.has(key)) {
      this.linkedTokens.set(key, Symbol(length.toString()))
    }
    return this.linkedTokens.get(key)!
  }

  get currentOffset(): number {
    return this.offset
  }

  set currentOffset(value: number) {
    this.offset = value
  }

  /**
   * Generate script content from current offset to target offset
   */
  * scriptUntil(targetOffset: number): Generator<CodeSegment> {
    yield [
      this.snapshotContent.slice(this.offset, targetOffset),
      undefined,
      this.offset,
      FULL_FEATURES,
    ]
    this.offset = targetOffset
  }

  /**
   * Generate context formal parameter
   */
  * contextFormalParam(
    vineCompFn: VineCompFn,
    options: {
      tabNum?: number
      lineWrapAtStart?: boolean
    } = {},
  ): Generator<CodeSegment> {
    const { tabNum = 2, lineWrapAtStart = true } = options
    const indent = ' '.repeat(tabNum)

    if (lineWrapAtStart) {
      yield '\n'
    }

    yield '  context: {\n'
    yield indent

    const hasSlots = vineCompFn.macrosInfoForVolar.some(m => m.macroType === 'vineSlots')
    const hasExpose = !!vineCompFn.expose
    const hasRawEmits = vineCompFn.emits.length > 0
      && (canHoistEmitsRawType(vineCompFn) || !vineCompFn.emitsTypeParam)

    yield hasRawEmits
      ? `emit: __VLS_VINE.VueDefineEmits<__VLS_VINE_${vineCompFn.fnName}_emits_raw__> & __VLS_VINE_${vineCompFn.fnName}_emits_raw__,`
      : 'emit: {},'

    if (hasSlots) {
      yield `\n${indent}`
      yield* generateContextSlots(this, vineCompFn, tabNum)
    }
    else {
      yield `\n${indent}slots?: Record<string, any>,`
    }

    if (hasExpose) {
      yield `\n${indent}`
      yield 'expose: __VLS_VINE.PickComponentExpose<typeof '
      yield vineCompFn.fnName
      yield '>,'
    }

    if (lineWrapAtStart) {
      yield '\n  \n'
    }
    else {
      yield '\n'
    }

    yield '}\n'
  }

  /**
   * Generate props type for macro or param definition
   */
  * propsType(
    type: 'param' | 'macro',
    vineCompFn: VineCompFn,
  ): Generator<CodeSegment> {
    yield* generatePropsType(this, type, vineCompFn)
  }

  /**
   * Generate prefix virtual code for component
   */
  * prefixVirtualCode(vineCompFn: VineCompFn): Generator<CodeSegment> {
    yield '\ntype '
    yield vineCompFn.fnName
    yield '_Props = Parameters<typeof '
    yield vineCompFn.fnName
    yield '>[0];\n\n'
  }

  /**
   * Generate function parameters with props and context
   */
  private* functionParameters(vineCompFn: VineCompFn): Generator<CodeSegment> {
    yield* this.scriptUntil(
      findFnDeclLeftParenIndex(
        vineCompFn.fnItselfNode!,
        this.snapshotContent,
      ) + 1,
    )

    if (vineCompFn.propsDefinitionBy === VinePropsDefinitionBy.macro) {
      yield `\n${INDENT_2}props: `
      yield* this.propsType('macro', vineCompFn)
      yield* this.contextFormalParam(vineCompFn)
    }
    else {
      yield* this.propsType('param', vineCompFn)
      yield* this.contextFormalParam(vineCompFn, {
        tabNum: 2,
        lineWrapAtStart: false,
      })
    }
  }

  /**
   * Generate component props and context definitions
   */
  * componentPropsAndContext(vineCompFn: VineCompFn): Generator<CodeSegment> {
    if (vineCompFn.propsDefinitionBy === VinePropsDefinitionBy.macro) {
      yield '\ntype __VLS_VINE_'
      yield vineCompFn.fnName
      yield '_props__ = '
      yield* generatePropsTypeRecord(this, vineCompFn)
      yield '\n'
    }

    if (Object.keys(vineCompFn.vineModels).length > 0) {
      yield* generateModelPropsType(this, vineCompFn)
    }

    const isNeedEmitsHelperType = (
      vineCompFn.emits.length > 0
      || Object.keys(vineCompFn.vineModels).length > 0
    )
    if (isNeedEmitsHelperType) {
      yield* generateEmitsHelperType(this, vineCompFn)
    }

    if (vineCompFn.isCustomElement) {
      yield* this.customElementConversion(vineCompFn)
    }

    yield* this.functionParameters(vineCompFn)
  }

  /**
   * Wrap custom element component with AsCustomElement helper
   * so the resulting type satisfies both the component function signature
   * and CustomElementConstructor (for customElements.define() calls).
   */
  private* customElementConversion(vineCompFn: VineCompFn): Generator<CodeSegment> {
    let declNode: unknown = vineCompFn.fnDeclNode
    if (isExportNamedDeclarationNode(declNode)) {
      declNode = declNode.declaration
    }

    if (isFunctionDeclarationNode(declNode) && declNode.id && declNode.body) {
      yield* this.scriptUntil(declNode.start!)
      yield 'const '
      this.offset = declNode.id.start!
      yield* this.scriptUntil(declNode.id.end!)
      yield ' = __VLS_VINE.AsCustomElement(function '
    }
    else if (isVariableDeclarationNode(declNode) && declNode.declarations) {
      const decl = declNode.declarations[0]
      if (decl.init) {
        yield* this.scriptUntil(decl.init.start!)
        yield '__VLS_VINE.AsCustomElement('
      }
    }
  }

  * vineExpose(vineCompFn: VineCompFn): Generator<CodeSegment> {
    yield* generateVineExpose(this, vineCompFn)
  }

  * linkedCodeTagForVineProp(vineCompFn: VineCompFn, vinePropMeta: VinePropMeta): Generator<CodeSegment> {
    yield* generateLinkedCodeTagForVineProp(this, vineCompFn, vinePropMeta)
  }

  * linkedCodeTagForVineSlots(macroCall: AstCallExpressionLike): Generator<CodeSegment> {
    yield* generateLinkedCodeTagForVineSlots(this, macroCall)
  }

  * linkedCodeTagForVineEmits(vineCompFn: VineCompFn, macroCall: AstCallExpressionLike): Generator<CodeSegment> {
    yield* generateLinkedCodeTagForVineEmits(this, vineCompFn, macroCall, canHoistEmitsRawType(vineCompFn))
  }

  * useTemplateRefTypeParams(call: AstCallExpressionLike, excludeBindings: Set<string>): Generator<CodeSegment> {
    yield* generateUseTemplateRefTypeParams(this, call, excludeBindings)
  }

  * virtualCodeByAstPositionSorted(
    vineCompFn: VineCompFn,
    context: { excludeBindings: Set<string> },
  ): Generator<CodeSegment> {
    const { excludeBindings } = context
    const sortedMacros = [...vineCompFn.macrosInfoForVolar].sort(
      ({ macroCall: a }, { macroCall: b }) => a.start! - b.start!,
    )

    for (const macroInfo of sortedMacros) {
      switch (macroInfo.macroType) {
        case 'vineProp':
          yield* this.linkedCodeTagForVineProp(vineCompFn, macroInfo.macroMeta)
          break
        case 'vineSlots':
          yield* this.linkedCodeTagForVineSlots(macroInfo.macroCall)
          break
        case 'vineEmits':
          yield* this.linkedCodeTagForVineEmits(vineCompFn, macroInfo.macroCall)
          break
        case 'vineExpose':
          yield* this.vineExpose(vineCompFn)
          break
        case 'useTemplateRef':
          yield* this.useTemplateRefTypeParams(macroInfo.macroCall, excludeBindings)
          break
        case 'vineValidators':
          yield* generateVineValidators(this, macroInfo.macroCall, vineCompFn.fnName)
          break
        case 'vineStyle':
          yield* generateVineStyle(this, macroInfo.macroCall)
          break
      }
    }
  }

  * styleScopedClasses(): Generator<CodeSegment> {
    yield* generateStyleScopedClasses(this.vineFileCtx)
  }
}
