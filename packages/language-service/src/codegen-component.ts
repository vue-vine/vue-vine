import type { MacroCodegenHost } from './codegen-macros'
import type { CodeSegment, VineCompFn } from './shared'
import { FULL_FEATURES } from './shared'

const SPECIAL_CHARS_REGEXP = /[:_.]/
const COMP_NAME_REGEXP = /^[a-z0-9\-]+$/i
const HYPHEN_LETTER_REGEXP = /-([a-z])/g
const NEEDS_QUOTES_REGEXP = /^[a-z_$][\w$]*$/i
const EMPTY_OBJECT_TYPE_REGEXP = /\{\s*\}/
const INDENT_4 = '    '

/**
 * Convert emit event name to Vue component props name (on-prefixed camelCase)
 */
export function convertEmitToOnHandler(emit: string): string {
  // Check if the emit name contains special characters (colon, underscore, dot, etc., but not hyphens)
  const hasSpecialChars = SPECIAL_CHARS_REGEXP.test(emit) && !COMP_NAME_REGEXP.test(emit)

  if (hasSpecialChars) {
    // For complex property names, keep the original format, add only the on prefix and capitalize the first letter
    const firstChar = emit.charAt(0).toUpperCase()
    return `on${firstChar}${emit.slice(1)}`
  }
  else {
    // For simple property names (including those with hyphens), perform camel case conversion
    const camelCaseEmit = emit.replace(HYPHEN_LETTER_REGEXP, (_, c) => c.toUpperCase())
    return `on${camelCaseEmit.charAt(0).toUpperCase()}${camelCaseEmit.slice(1)}`
  }
}

/**
 * Check if a property name needs to be quoted in object literal
 */
export function needsQuotes(propName: string): boolean {
  return !NEEDS_QUOTES_REGEXP.test(propName)
}

/**
 * Generate context slots definition
 */
export function* generateContextSlots(
  host: MacroCodegenHost,
  vineCompFn: VineCompFn,
  tabNum = 2,
): Generator<CodeSegment> {
  const innerIndent = ' '.repeat(tabNum + 2)
  const outerIndent = ' '.repeat(tabNum)

  yield 'slots: {'

  for (const slot of vineCompFn.slotsNamesInTemplate) {
    const slotPropTypeLiteralNode = vineCompFn.slots[slot]?.props

    yield `\n${innerIndent}`

    if (slot !== 'default') {
      const token = host.getOrCreateLinkedToken(`slot:${slot}`, slot.length)
      yield ['', undefined, 0, { __linkedToken: token }]
    }

    yield slot
    yield ': '

    if (slotPropTypeLiteralNode) {
      yield '(props: '
      yield host.vineFileCtx.getAstNodeContent(slotPropTypeLiteralNode)
      yield ') => any'
    }
    else {
      yield 'unknown'
    }

    yield ', '
  }

  yield `\n${outerIndent}},`
}

function findEmitOriginalSpan(
  vineCompFn: VineCompFn,
  emit: string,
): { start: number, end: number } | undefined {
  // 1. Type-parameter emits: `vineEmits<{ foo: [string] }>()`
  const typeParam = vineCompFn.emitsTypeParam as { members?: Array<{ type?: string, key?: { type?: string, name?: string, value?: unknown, start?: number, end?: number } }> } | undefined
  if (typeParam?.members) {
    for (const member of typeParam.members) {
      const key = member.key
      if (!key || typeof key.start !== 'number' || typeof key.end !== 'number') {
        continue
      }
      if (key.type === 'Identifier' && key.name === emit) {
        return { start: key.start, end: key.end }
      }
      if ((key.type === 'Literal' || key.type === 'StringLiteral') && key.value === emit) {
        const len = key.end - key.start
        return len >= 2
          ? { start: key.start + 1, end: key.end - 1 }
          : { start: key.start, end: key.end }
      }
    }
  }

  // 2. Runtime array emits: `vineEmits(['bar'])`
  const emitsMacro = vineCompFn.macrosInfoForVolar.find(m => m.macroType === 'vineEmits')
  const firstArg = (emitsMacro?.macroCall as { arguments?: Array<{ type?: string, elements?: Array<{ type?: string, value?: unknown, start?: number, end?: number } | null> }> } | undefined)?.arguments?.[0]
  if (firstArg?.type === 'ArrayExpression' && firstArg.elements) {
    for (const el of firstArg.elements) {
      if (
        el
        && (el.type === 'Literal' || el.type === 'StringLiteral')
        && el.value === emit
        && typeof el.start === 'number'
        && typeof el.end === 'number'
      ) {
        const len = el.end - el.start
        return len >= 2
          ? { start: el.start + 1, end: el.end - 1 }
          : { start: el.start, end: el.end }
      }
    }
  }

  return undefined
}

/**
 * Generate single emit prop entry
 */
function* generateEmitPropEntry(
  host: MacroCodegenHost,
  vineCompFn: VineCompFn,
  emit: string,
  fnName: string,
  hasTypeParam: boolean,
): Generator<CodeSegment> {
  const onEmit = convertEmitToOnHandler(emit)
  const quotedPropName = needsQuotes(onEmit) ? `'${onEmit}'` : onEmit

  yield INDENT_4

  if (hasTypeParam) {
    const token = host.getOrCreateLinkedToken(`emit:${emit}`, onEmit.length)
    yield ['', undefined, 0, { __linkedToken: token }]
  }

  const origSpan = findEmitOriginalSpan(vineCompFn, emit)
  if (origSpan) {
    yield [
      quotedPropName,
      undefined,
      origSpan.start,
      {
        navigation: true,
        __originalLength: origSpan.end - origSpan.start,
      },
    ]
  }
  else {
    yield quotedPropName
  }
  yield `?: __VLS_VINE_${fnName}_emits__['${emit}']`
}

/**
 * Generate emit props object
 */
function* generateEmitProps(
  host: MacroCodegenHost,
  vineCompFn: VineCompFn,
): Generator<CodeSegment> {
  yield '{'

  const emits = vineCompFn.emits
  for (let i = 0; i < emits.length; i++) {
    yield* generateEmitPropEntry(
      host,
      vineCompFn,
      emits[i],
      vineCompFn.fnName,
      !!vineCompFn.emitsTypeParam,
    )
    if (i < emits.length - 1) {
      yield ', '
    }
  }

  yield '\n'

  for (const modelName of Object.keys(vineCompFn.vineModels)) {
    yield INDENT_4
    yield `'onUpdate:${modelName}'`
    yield `?: __VLS_VINE_${vineCompFn.fnName}_emits__['update:${modelName}']\n`
  }

  yield '}'
}

/**
 * Generate props type for macro or param definition
 */
export function* generatePropsType(
  host: MacroCodegenHost,
  type: 'param' | 'macro',
  vineCompFn: VineCompFn,
): Generator<CodeSegment> {
  const typeParts: CodeSegment[][] = []

  if (type === 'macro') {
    typeParts.push([`__VLS_VINE.VineComponentCommonProps & __VLS_VINE_${vineCompFn.fnName}_props__`])
  }
  else {
    const formalParamTypeNode = vineCompFn.propsFormalParamType
    if (formalParamTypeNode) {
      yield* host.scriptUntil(formalParamTypeNode.start!)
      yield `__VLS_VINE.VineComponentCommonProps & `
      yield* host.scriptUntil(formalParamTypeNode.end!)
    }
    else {
      typeParts.push(['__VLS_VINE.VineComponentCommonProps'])
    }
  }

  const emitPropsSegments = [...generateEmitProps(host, vineCompFn)]
  const emitPropsStr = emitPropsSegments
    .map(seg => (typeof seg === 'string' ? seg : seg[0]))
    .join('')

  if (!EMPTY_OBJECT_TYPE_REGEXP.test(emitPropsStr)) {
    typeParts.push(emitPropsSegments)
  }

  if (Object.keys(vineCompFn.vineModels).length > 0) {
    typeParts.push([`__VLS_VINE_${vineCompFn.fnName}_models__`])
  }

  if (type === 'param' && vineCompFn.propsFormalParamType && typeParts.length > 0) {
    yield ' & '
  }

  for (let i = 0; i < typeParts.length; i++) {
    if (i > 0) {
      yield ' & '
    }
    yield* typeParts[i]
  }
  yield ','
}

/**
 * Generate model props type definition
 */
export function* generateModelPropsType(
  host: MacroCodegenHost,
  vineCompFn: VineCompFn,
): Generator<CodeSegment> {
  yield '\ntype __VLS_VINE_'
  yield vineCompFn.fnName
  yield '_models__ = {'

  for (const [modelName, model] of Object.entries(vineCompFn.vineModels)) {
    const { modelNameAstNode, typeParameter, modifiersTypeParameter, modelModifiersName } = model
    const modelType = typeParameter
      ? host.vineFileCtx.getAstNodeContent(typeParameter)
      : 'unknown'
    const modifiersKeyType = modifiersTypeParameter
      ? host.vineFileCtx.getAstNodeContent(modifiersTypeParameter)
      : 'string'

    yield `\n${INDENT_4}`
    if (modelNameAstNode) {
      yield [`'${modelName}'`, undefined, modelNameAstNode.start!, FULL_FEATURES]
    }
    else {
      yield `'${modelName}'`
    }
    yield `?: ${modelType},`

    yield `\n${INDENT_4}'${modelModifiersName}'`
    yield `?: Partial<Record<${modifiersKeyType}, true | undefined>>`
  }

  yield '\n};'
}

/**
 * Whether `vineEmits<{ ... }>()` type literal can be safely hoisted above the component
 * function so `vineEmits`, `context.emit`, and component props share a single TS symbol.
 */
export function canHoistEmitsRawType(vineCompFn: VineCompFn): boolean {
  if (!vineCompFn.emitsTypeParam) {
    return false
  }
  const typeParams = (vineCompFn.fnItselfNode as { typeParameters?: { params?: unknown[] } } | undefined)?.typeParameters?.params
  return !typeParams || typeParams.length === 0
}

/**
 * Generate emits helper type definition
 */
export function* generateEmitsHelperType(
  host: MacroCodegenHost,
  vineCompFn: VineCompFn,
): Generator<CodeSegment> {
  const fnName = vineCompFn.fnName
  const hasEmits = vineCompFn.emits.length > 0
  const hasRawAlias = hasEmits && (canHoistEmitsRawType(vineCompFn) || !vineCompFn.emitsTypeParam)

  if (hasRawAlias) {
    yield `\ntype __VLS_VINE_${fnName}_emits_raw__ = `
    if (vineCompFn.emitsTypeParam) {
      yield [
        host.vineFileCtx.getAstNodeContent(vineCompFn.emitsTypeParam),
        undefined,
        vineCompFn.emitsTypeParam.start!,
        FULL_FEATURES,
      ]
    }
    else {
      yield '{'
      for (let i = 0; i < vineCompFn.emits.length; i++) {
        const emit = vineCompFn.emits[i]
        if (i > 0) {
          yield ', '
        }
        const origSpan = findEmitOriginalSpan(vineCompFn, emit)
        if (origSpan) {
          yield [
            `'${emit}'`,
            undefined,
            origSpan.start,
            {
              navigation: true,
              __originalLength: origSpan.end - origSpan.start,
            },
          ]
        }
        else {
          yield `'${emit}'`
        }
        yield ': any[]'
      }
      yield '}'
    }
    yield ';'
  }

  yield '\ntype __VLS_VINE_'
  yield fnName
  yield '_emits__ = '

  const typeParts: string[] = []

  if (hasEmits) {
    if (hasRawAlias) {
      typeParts.push(`__VLS_ShortEmitsToObject<__VLS_VINE_${fnName}_emits_raw__>`)
    }
    else {
      const emitsType = host.vineFileCtx.getAstNodeContent(vineCompFn.emitsTypeParam!)
      typeParts.push(`__VLS_ShortEmitsToObject<${emitsType}>`)
    }
  }

  if (Object.keys(vineCompFn.vineModels).length > 0) {
    const modelEntries = Object.entries(vineCompFn.vineModels)
      .map(([modelName, model]) => {
        const modelType = model.typeParameter
          ? host.vineFileCtx.getAstNodeContent(model.typeParameter)
          : 'unknown'
        return `'update:${modelName}': [${modelType}]`
      })
      .join(', ')
    typeParts.push(`{${modelEntries} }`)
  }

  yield typeParts.join(' & ')
  yield ';\n'
}

/**
 * Generate props type record with __linkedToken for each prop name
 */
export function* generatePropsTypeRecord(
  host: MacroCodegenHost,
  vineCompFn: VineCompFn,
): Generator<CodeSegment> {
  const entries = Object.entries(vineCompFn.props)
  if (entries.length === 0) {
    yield '{}'
    return
  }
  yield '{\n'
  for (const [propName, propMeta] of entries) {
    if (propMeta.jsDocComments) {
      for (const comment of propMeta.jsDocComments) {
        yield `/*${comment.value}*/\n`
      }
    }
    const token = host.getOrCreateLinkedToken(`prop:${propName}`, propName.length)
    yield ['', undefined, 0, { __linkedToken: token }]
    yield propName
    yield propMeta.isRequired ? '' : '?'
    yield `: ${propMeta.typeAnnotationRaw ?? 'any'},\n`
  }
  yield '}'
}
