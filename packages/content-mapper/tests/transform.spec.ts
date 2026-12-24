import { SpanMapKind } from 'ts-content-mapper'
import { describe, expect, it } from 'vitest'
import { createVueVineContentMapper, transformVineFile } from '../src'

describe('transformVineFile', () => {
  it('generates virtual TypeScript and sorted non-overlapping span mappings for a .vine file', () => {
    const source = `import { ref } from 'vue'

export function Counter(props: { initial: number }) {
  const count = ref(props.initial)
  return vine\`
    <button @click="count++">{{ count }}</button>
  \`
}
`
    const result = transformVineFile('/project/src/Counter.vine', source)

    expect(result.extension).toBe('.ts')
    expect(result.text).toContain('export function Counter')
    expect(result.diagnostics).toBeUndefined()
    expect(result.mappings).toBeDefined()
    expect(result.mappings!.length).toBeGreaterThan(0)

    // Verify protocol invariant: virtual spans are sorted and non-overlapping
    let prevEnd = 0
    for (const [vStart, vLen, oStart, oLen] of result.mappings!) {
      expect(vStart).toBeGreaterThanOrEqual(prevEnd)
      expect(vLen).toBeGreaterThanOrEqual(0)
      expect(oStart).toBeGreaterThanOrEqual(0)
      expect(oLen).toBeGreaterThanOrEqual(0)
      expect(vStart + vLen).toBeLessThanOrEqual(result.text.length)
      expect(oStart + oLen).toBeLessThanOrEqual(source.length)
      prevEnd = vStart + vLen
    }

    // Verify `count` in template interpolation maps back to the original `.vine` offset
    const templateCountOffset = source.indexOf('{{ count }}') + 3
    const mappedToTemplateCount = result.mappings!.some(([vStart, vLen, oStart, oLen, kind]) =>
      kind === SpanMapKind.Verbatim
      && oStart <= templateCountOffset
      && templateCountOffset + 'count'.length <= oStart + oLen
      && result.text.slice(vStart, vStart + vLen).includes('count'),
    )
    expect(mappedToTemplateCount).toBe(true)
  })

  it('reports Vine compile errors as mapper diagnostics in original coordinates', () => {
    const source = `export function BadComp() {
  vineProp<string>()
  return vine\`<div>hi</div>\`
}
`
    const result = transformVineFile('/project/src/BadComp.vine', source)
    expect(result.extension).toBe('.ts')
    expect(result.diagnostics).toBeDefined()
    expect(result.diagnostics!.length).toBeGreaterThan(0)
    expect(result.diagnostics![0].start).toBeGreaterThanOrEqual(0)
    expect(result.diagnostics![0].messageText.length).toBeGreaterThan(0)
  })

  it('supports openProject and transform via createVueVineContentMapper', async () => {
    const mapper = createVueVineContentMapper()
    expect(mapper.diagnosticSource).toBe('vue-vine')

    const openResult = await mapper.openProject!(
      {
        configFileName: '/project/tsconfig.json',
        projectHandle: 'p1',
        options: { target: 3.5, languageFeatures: true },
        compilerOptions: {},
      },
      {
        positionEncoding: 'utf-16',
        signal: new AbortController().signal,
      },
    )

    expect(openResult.project?.languageFeatures).toBe(true)

    const transformed = await mapper.transform(
      {
        fileName: '/project/src/Hello.vine',
        content: `export function Hello() { return vine\`<div>Hello</div>\` }\n`,
        projectHandle: 'p1',
      },
      {
        positionEncoding: 'utf-16',
        signal: new AbortController().signal,
        project: openResult.project!,
        openProjectParams: {
          configFileName: '/project/tsconfig.json',
          projectHandle: 'p1',
          options: { target: 3.5, languageFeatures: true },
          compilerOptions: {},
        },
      },
    )

    expect(transformed.extension).toBe('.ts')
    expect(transformed.text).toContain('export function Hello')
  })
})
