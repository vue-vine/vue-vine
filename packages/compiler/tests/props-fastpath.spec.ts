import type { VineCompilerHooks, VineCompilerOptions } from '../src'
import { Project } from 'ts-morph'
import { describe, expect, it, vi } from 'vitest'
import { compileVineTypeScriptFile, createCompilerCtx } from '../src'
import { VineBindingTypes } from '../src/constants'
import { VinePropsDefinitionBy } from '../src/types'

function compileWithTsMorphSpy(
  vineFileContent: string,
  extraFiles: Record<string, string> = {},
  option: VineCompilerOptions = {},
) {
  const project = new Project({
    compilerOptions: {
      strict: true,
    },
  })
  const fileId = 'test-fastpath.vine.ts'
  project.createSourceFile(fileId, vineFileContent)
  for (const [extraPath, extraContent] of Object.entries(extraFiles)) {
    project.createSourceFile(extraPath, extraContent)
  }
  const typeChecker = project.getTypeChecker()

  const getTsMorphSpy = vi.fn(() => ({
    project,
    typeChecker,
  }))

  const compilerCtx = createCompilerCtx(option)
  const compilerHooks = {
    getCompilerCtx: () => compilerCtx,
    getTsMorph: getTsMorphSpy,
    onError: (err) => { compilerCtx.vineCompileErrors.push(err) },
    onWarn: (warn) => { compilerCtx.vineCompileWarnings.push(warn) },
    onBindFileCtx: (id, fileCtx) => compilerCtx.fileCtxMap.set(id, fileCtx),
  } as VineCompilerHooks

  compileVineTypeScriptFile(vineFileContent, fileId, { compilerHooks })

  const fileCtx = compilerCtx.fileCtxMap.get(fileId)
  return {
    compilerCtx,
    fileCtx,
    getTsMorphSpy,
  }
}

describe('same-file interface/type props static fast-path', () => {
  it('resolves non-exported interface props without calling getTsMorph', () => {
    const content = `
interface MyProps {
  title: string
  count?: number
  disabled?: boolean
  'aria-label'?: string
  'aria-busy'?: boolean | 'true' | 'false'
}

export function MyComp(props: MyProps) {
  return vine\`<div>{{ title }} {{ count }}</div>\`
}
`
    const { compilerCtx, fileCtx, getTsMorphSpy } = compileWithTsMorphSpy(content)
    expect(compilerCtx.vineCompileErrors).toHaveLength(0)
    expect(getTsMorphSpy).not.toHaveBeenCalled()

    const comp = fileCtx?.vineCompFns.find(fn => fn.fnName === 'MyComp')
    expect(comp).toBeDefined()
    expect(comp?.propsDefinitionBy).toBe(VinePropsDefinitionBy.typeReference)
    expect(comp?.props).toEqual({
      'title': {
        isFromMacroDefine: false,
        isRequired: true,
        isMaybeBool: false,
        typeAnnotationRaw: 'string',
      },
      'count': {
        isFromMacroDefine: false,
        isRequired: false,
        isMaybeBool: false,
        typeAnnotationRaw: 'number',
      },
      'disabled': {
        isFromMacroDefine: false,
        isRequired: false,
        isMaybeBool: true,
        typeAnnotationRaw: 'boolean',
      },
      'aria-label': {
        isFromMacroDefine: false,
        isRequired: false,
        isMaybeBool: false,
        typeAnnotationRaw: 'string',
        nameNeedQuoted: true,
      },
      'aria-busy': {
        isFromMacroDefine: false,
        isRequired: false,
        isMaybeBool: true,
        typeAnnotationRaw: 'boolean | \'true\' | \'false\'',
        nameNeedQuoted: true,
      },
    })
    expect(comp?.bindings.title).toBe(VineBindingTypes.PROPS)
    expect(comp?.bindings.disabled).toBe(VineBindingTypes.PROPS)
  })

  it('resolves exported interface and type alias props with destructured defaults without calling getTsMorph', () => {
    const content = `
export interface ExportedInterfaceProps {
  label: string
  active?: boolean
  size?: 'sm' | 'md' | 'lg'
}

export type ExportedTypeProps = {
  items: string[]
  readonlyTags: readonly string[]
  pair: [string, number]
  config: { nested: boolean }
  onClick: (id: number) => void
  flag?: true | undefined
  strBool?: 'false' | 'other'
  meta?: null | undefined | symbol | bigint | void | any | unknown | never | object
  negNum?: -1
}

export function CompA({ label, active = true }: ExportedInterfaceProps) {
  return vine\`<div>{{ label }} {{ active }}</div>\`
}

export function CompB({ items = [], flag = true }: ExportedTypeProps) {
  return vine\`<div>{{ items.length }} {{ flag }}</div>\`
}
`
    const { compilerCtx, fileCtx, getTsMorphSpy } = compileWithTsMorphSpy(content)
    expect(compilerCtx.vineCompileErrors).toHaveLength(0)
    expect(getTsMorphSpy).not.toHaveBeenCalled()

    const compA = fileCtx?.vineCompFns.find(fn => fn.fnName === 'CompA')
    expect(compA?.propsDefinitionBy).toBe(VinePropsDefinitionBy.typeReference)
    expect(compA?.props.label.isRequired).toBe(true)
    expect(compA?.props.label.isMaybeBool).toBe(false)
    expect(compA?.props.active.isRequired).toBe(false)
    expect(compA?.props.active.isMaybeBool).toBe(true)
    expect(compA?.props.active.default).toBeDefined()
    expect(compA?.props.size.isMaybeBool).toBe(false)
    expect(compA?.bindings.label).toBe(VineBindingTypes.SETUP_REF)
    expect(compA?.bindings.active).toBe(VineBindingTypes.SETUP_REF)
    expect(compA?.bindings.size).toBe(VineBindingTypes.PROPS)

    const compB = fileCtx?.vineCompFns.find(fn => fn.fnName === 'CompB')
    expect(compB?.propsDefinitionBy).toBe(VinePropsDefinitionBy.typeReference)
    expect(compB?.props.items.isMaybeBool).toBe(false)
    expect(compB?.props.items.default).toBeDefined()
    expect(compB?.props.readonlyTags.isMaybeBool).toBe(false)
    expect(compB?.props.pair.isMaybeBool).toBe(false)
    expect(compB?.props.config.isMaybeBool).toBe(false)
    expect(compB?.props.onClick.isMaybeBool).toBe(false)
    expect(compB?.props.flag.isMaybeBool).toBe(true)
    expect(compB?.props.flag.default).toBeDefined()
    expect(compB?.props.strBool.isMaybeBool).toBe(true)
    expect(compB?.props.meta.isMaybeBool).toBe(false)
    expect(compB?.props.negNum.isMaybeBool).toBe(false)
  })

  it('resolves non-exported type alias and empty interface without calling getTsMorph', () => {
    const content = `
type LocalProps = {
  name: string
  checked: (boolean)
}

interface EmptyProps {}

export function LocalComp(props: LocalProps) {
  return vine\`<div>{{ name }}</div>\`
}

export function EmptyComp(props: EmptyProps) {
  return vine\`<div>empty</div>\`
}
`
    const { compilerCtx, fileCtx, getTsMorphSpy } = compileWithTsMorphSpy(content)
    expect(compilerCtx.vineCompileErrors).toHaveLength(0)
    expect(getTsMorphSpy).not.toHaveBeenCalled()

    const localComp = fileCtx?.vineCompFns.find(fn => fn.fnName === 'LocalComp')
    expect(localComp?.props.name.isMaybeBool).toBe(false)
    expect(localComp?.props.checked.isMaybeBool).toBe(true)

    const emptyComp = fileCtx?.vineCompFns.find(fn => fn.fnName === 'EmptyComp')
    expect(emptyComp?.props).toEqual({})
  })

  it('falls back to ts-morph when interface uses extends', () => {
    const content = `
interface BaseProps {
  id: string
}
interface ChildProps extends BaseProps {
  active?: boolean
}

export function ChildComp(props: ChildProps) {
  return vine\`<div>{{ id }}</div>\`
}
`
    const { compilerCtx, fileCtx, getTsMorphSpy } = compileWithTsMorphSpy(content)
    expect(compilerCtx.vineCompileErrors).toHaveLength(0)
    expect(getTsMorphSpy).toHaveBeenCalledTimes(1)

    const comp = fileCtx?.vineCompFns.find(fn => fn.fnName === 'ChildComp')
    expect(comp?.props.id.isRequired).toBe(true)
    expect(comp?.props.active.isMaybeBool).toBe(true)
  })

  it('falls back to ts-morph for generic props and generic components', () => {
    const content = `
interface GenericProps<T> {
  value: T
}

interface SimpleProps {
  label: string
}

export function GenericPropComp(props: GenericProps<boolean>) {
  return vine\`<div>{{ value }}</div>\`
}

export function GenericFnComp<T extends string>(props: SimpleProps) {
  return vine\`<div>{{ label }}</div>\`
}
`
    const { compilerCtx, fileCtx, getTsMorphSpy } = compileWithTsMorphSpy(content)
    expect(compilerCtx.vineCompileErrors).toHaveLength(0)
    expect(getTsMorphSpy).toHaveBeenCalledTimes(2)

    const genericPropComp = fileCtx?.vineCompFns.find(fn => fn.fnName === 'GenericPropComp')
    expect(genericPropComp?.props.value.isMaybeBool).toBe(true)

    const genericFnComp = fileCtx?.vineCompFns.find(fn => fn.fnName === 'GenericFnComp')
    expect(genericFnComp?.props.label.isRequired).toBe(true)
  })

  it('falls back to ts-morph for union and intersection type aliases', () => {
    const content = `
type A = { a: string }
type B = { b?: boolean }
type CombinedProps = A & B

export function CombinedComp(props: CombinedProps) {
  return vine\`<div>{{ a }}</div>\`
}
`
    const { compilerCtx, fileCtx, getTsMorphSpy } = compileWithTsMorphSpy(content)
    expect(compilerCtx.vineCompileErrors).toHaveLength(0)
    expect(getTsMorphSpy).toHaveBeenCalledTimes(1)

    const comp = fileCtx?.vineCompFns.find(fn => fn.fnName === 'CombinedComp')
    expect(comp?.props.a.isRequired).toBe(true)
    expect(comp?.props.b.isMaybeBool).toBe(true)
  })

  it('falls back to ts-morph when a property references another type alias', () => {
    const content = `
type MyFlag = boolean

interface PropsWithTypeRef {
  title: string
  flag?: MyFlag
}

export function FlagComp(props: PropsWithTypeRef) {
  return vine\`<div>{{ title }} {{ flag }}</div>\`
}
`
    const { compilerCtx, fileCtx, getTsMorphSpy } = compileWithTsMorphSpy(content)
    expect(compilerCtx.vineCompileErrors).toHaveLength(0)
    expect(getTsMorphSpy).toHaveBeenCalledTimes(1)

    const comp = fileCtx?.vineCompFns.find(fn => fn.fnName === 'FlagComp')
    expect(comp?.props.title.isMaybeBool).toBe(false)
    expect(comp?.props.flag.isMaybeBool).toBe(true)
  })

  it('falls back to ts-morph for imported props types', () => {
    const content = `
import type { ExternalProps } from './external-props'

export function ImportedComp(props: ExternalProps) {
  return vine\`<div>{{ text }}</div>\`
}
`
    const { compilerCtx, fileCtx, getTsMorphSpy } = compileWithTsMorphSpy(content, {
      'external-props.ts': `
export interface ExternalProps {
  text: string
  visible?: boolean
}
`,
    })
    expect(compilerCtx.vineCompileErrors).toHaveLength(0)
    expect(getTsMorphSpy).toHaveBeenCalledTimes(1)

    const comp = fileCtx?.vineCompFns.find(fn => fn.fnName === 'ImportedComp')
    expect(comp?.props.text.isRequired).toBe(true)
    expect(comp?.props.visible.isMaybeBool).toBe(true)
  })

  it('falls back to ts-morph for merged interfaces and non-property members', () => {
    const content = `
interface MergedProps {
  a: string
}
interface MergedProps {
  b?: boolean
}

interface IndexSigProps {
  title: string
  [key: string]: unknown
}

export function MergedComp(props: MergedProps) {
  return vine\`<div>{{ a }}</div>\`
}

export function IndexSigComp(props: IndexSigProps) {
  return vine\`<div>{{ title }}</div>\`
}
`
    const { compilerCtx, fileCtx, getTsMorphSpy } = compileWithTsMorphSpy(content)
    expect(compilerCtx.vineCompileErrors).toHaveLength(0)
    expect(getTsMorphSpy).toHaveBeenCalledTimes(2)

    const mergedComp = fileCtx?.vineCompFns.find(fn => fn.fnName === 'MergedComp')
    expect(mergedComp?.props.a.isRequired).toBe(true)
    expect(mergedComp?.props.b.isMaybeBool).toBe(true)

    const indexSigComp = fileCtx?.vineCompFns.find(fn => fn.fnName === 'IndexSigComp')
    expect(indexSigComp?.props.title.isRequired).toBe(true)
  })

  it('detects boolean union types in inline object literal props', () => {
    const content = `
export function Plain(props: { disabled?: boolean }) {
  return vine\`<div>{{ disabled }}</div>\`
}

export function WithUndef(props: { disabled?: boolean | undefined }) {
  return vine\`<div>{{ disabled }}</div>\`
}

export function WithNull(props: { disabled?: boolean | null }) {
  return vine\`<div>{{ disabled }}</div>\`
}

export function WithString(props: { disabled?: boolean | string }) {
  return vine\`<div>{{ disabled }}</div>\`
}

export function NonBool(props: { label?: string | number }) {
  return vine\`<div>{{ label }}</div>\`
}
`
    const { compilerCtx, fileCtx, getTsMorphSpy } = compileWithTsMorphSpy(content)
    expect(compilerCtx.vineCompileErrors).toHaveLength(0)
    expect(getTsMorphSpy).not.toHaveBeenCalled()

    const comp = (name: string) => fileCtx?.vineCompFns.find(fn => fn.fnName === name)
    expect(comp('Plain')?.props.disabled.isMaybeBool).toBe(true)
    expect(comp('WithUndef')?.props.disabled.isMaybeBool).toBe(true)
    expect(comp('WithNull')?.props.disabled.isMaybeBool).toBe(true)
    expect(comp('WithString')?.props.disabled.isMaybeBool).toBe(true)
    expect(comp('NonBool')?.props.label.isMaybeBool).toBe(false)

    const output = fileCtx?.fileMagicCode.toString() ?? ''
    expect(output.match(/type: Boolean/g)).toHaveLength(4)
  })
})
