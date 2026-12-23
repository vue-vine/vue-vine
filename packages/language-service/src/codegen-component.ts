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

/**
 * Generate single emit prop entry
 */
function* generateEmitPropEntry(
  host: MacroCodegenHost,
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

  yield quotedPropName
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
): Generator<CodeSegment, string> {
  const typeParts: string[] = []

  if (type === 'macro') {
    typeParts.push(`__VLS_VINE.VineComponentCommonProps & __VLS_VINE_${vineCompFn.fnName}_props__`)
  }
  else {
    const formalParamTypeNode = vineCompFn.propsFormalParamType
    if (formalParamTypeNode) {
      yield* host.scriptUntil(formalParamTypeNode.start!)
      yield `__VLS_VINE.VineComponentCommonProps & `
      yield* host.scriptUntil(formalParamTypeNode.end!)
    }
    else {
      typeParts.push('__VLS_VINE.VineComponentCommonProps')
    }
  }

  const emitPropsSegments: string[] = []
  for (const seg of generateEmitProps(host, vineCompFn)) {
    if (typeof seg === 'string') {
      emitPropsSegments.push(seg)
    }
  }
  const emitPropsStr = emitPropsSegments.join('')

  if (!EMPTY_OBJECT_TYPE_REGEXP.test(emitPropsStr)) {
    typeParts.push(emitPropsStr)
  }

  if (Object.keys(vineCompFn.vineModels).length > 0) {
    const modelPropsStr = `__VLS_VINE_${vineCompFn.fnName}_models__`
    typeParts.push(modelPropsStr)
  }

  if (type === 'param' && vineCompFn.propsFormalParamType && typeParts.length > 0) {
    return ` & ${typeParts.filter(Boolean).join(' & ')},`
  }

  return `${typeParts.filter(Boolean).join(' & ')},`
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
 * Generate emits helper type definition
 */
export function* generateEmitsHelperType(
  host: MacroCodegenHost,
  vineCompFn: VineCompFn,
): Generator<CodeSegment> {
  yield '\ntype __VLS_VINE_'
  yield vineCompFn.fnName
  yield '_emits__ = '

  const typeParts: string[] = []

  if (vineCompFn.emits.length > 0) {
    const emitsType = vineCompFn.emitsTypeParam
      ? host.vineFileCtx.getAstNodeContent(vineCompFn.emitsTypeParam)
      : `{${vineCompFn.emits.map(emit => `'${emit}': any`).join(', ')}}`
    typeParts.push(`__VLS_NormalizeEmits<__VLS_VINE.VueDefineEmits<${emitsType}>>`)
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
