import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import process from 'node:process'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const pkgRoot = resolve(import.meta.dirname, '..')
const repoRoot = resolve(pkgRoot, '../..')

function getTs7BinPath(): string {
  const ts7PkgJson = require.resolve('@typescript/native/package.json')
  return join(dirname(ts7PkgJson), 'bin/tsc')
}

function runTs7(args: string[], cwd: string) {
  return spawnSync(process.execPath, [getTs7BinPath(), ...args], {
    cwd,
    encoding: 'utf-8',
    timeout: 60_000,
  })
}

describe('ts 7.1 content mapper integration (real tsc --runExternalCode)', () => {
  let workDir: string

  beforeAll(() => {
    const serverDist = join(pkgRoot, 'dist/server.js')
    if (!existsSync(serverDist)) {
      throw new Error(
        `Missing ${serverDist}. Build @vue-vine/content-mapper before running integration tests.`,
      )
    }

    workDir = mkdtempSync(join(tmpdir(), 'vue-vine-cm-ts7-'))
    const nm = join(workDir, 'node_modules')
    mkdirSync(join(nm, '@vue-vine'), { recursive: true })

    // Link packages needed for type-checking `.vine` files in the temp project
    symlinkSync(pkgRoot, join(nm, '@vue-vine/content-mapper'), 'dir')
    symlinkSync(join(repoRoot, 'packages/vue-vine'), join(nm, 'vue-vine'), 'dir')
    symlinkSync(dirname(require.resolve('vue/package.json')), join(nm, 'vue'), 'dir')

    // Link @vue/* runtime type packages used by vue's d.ts
    const vueDir = dirname(require.resolve('vue/package.json'))
    const vueParentNm = resolve(vueDir, '..')
    if (existsSync(join(vueParentNm, '@vue'))) {
      symlinkSync(join(vueParentNm, '@vue'), join(nm, '@vue'), 'dir')
    }
  })

  afterAll(() => {
    if (workDir) {
      rmSync(workDir, { recursive: true, force: true })
    }
  })

  it('type-checks a valid .vine component and a .ts importer with zero errors', () => {
    const proj = join(workDir, 'valid-proj')
    mkdirSync(join(proj, 'src'), { recursive: true })

    writeFileSync(
      join(proj, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          target: 'ESNext',
          module: 'ESNext',
          moduleResolution: 'bundler',
          strict: true,
          noEmit: true,
          skipLibCheck: true,
        },
        contentMappers: [
          {
            package: '@vue-vine/content-mapper',
            extensions: ['.vine'],
          },
        ],
        include: ['src/**/*.ts', 'src/**/*.vine'],
      }, null, 2),
    )

    writeFileSync(
      join(proj, 'src/Greeting.vine'),
      `import { ref } from 'vue'

export function Greeting(props: { name: string }) {
  const count = ref(0)
  const label: string = props.name
  return vine\`
    <div>{{ label }} - {{ count }}</div>
  \`
}
`,
    )

    writeFileSync(
      join(proj, 'src/main.ts'),
      `import { Greeting } from './Greeting.vine'

export const comp = Greeting
`,
    )

    const res = runTs7(['-p', 'tsconfig.json', '--runExternalCode'], proj)
    expect(res.stdout + res.stderr).toBe('')
    expect(res.status).toBe(0)
  })

  it('type-checks child component emits and slots without TS2339 on context', () => {
    const proj = join(workDir, 'emits-slots-proj')
    mkdirSync(join(proj, 'src'), { recursive: true })

    writeFileSync(
      join(proj, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          target: 'ESNext',
          module: 'ESNext',
          moduleResolution: 'bundler',
          strict: true,
          noEmit: true,
          skipLibCheck: true,
        },
        contentMappers: [
          {
            package: '@vue-vine/content-mapper',
            extensions: ['.vine'],
          },
        ],
        include: ['src/**/*.vine'],
      }, null, 2),
    )

    writeFileSync(
      join(proj, 'src/EmitsAndSlots.vine'),
      `import { ref } from 'vue'

function ChildEmits() {
  const emits = vineEmits<{
    foo: [string]
  }>()
  return vine\`
    <button @click="emits('foo', 'hi')">click</button>
  \`
}

function ChildPlain() {
  return vine\`
    <div><slot /></div>
  \`
}

export function Parent() {
  const count = ref(0)
  const onFoo = (val: string) => {
    if (val) count.value++
  }
  return vine\`
    <div>
      <ChildEmits @foo="onFoo" />
      <ChildPlain><span>hello</span></ChildPlain>
    </div>
  \`
}
`,
    )

    const res = runTs7(['-p', 'tsconfig.json', '--runExternalCode'], proj)
    expect(res.stdout + res.stderr).toBe('')
    expect(res.status).toBe(0)
  })

  it('reports script and template type errors mapped back to the original .vine line & column', () => {
    const proj = join(workDir, 'error-proj')
    mkdirSync(join(proj, 'src'), { recursive: true })

    writeFileSync(
      join(proj, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          target: 'ESNext',
          module: 'ESNext',
          moduleResolution: 'bundler',
          strict: true,
          noEmit: true,
          skipLibCheck: true,
        },
        contentMappers: [
          {
            package: '@vue-vine/content-mapper',
            extensions: ['.vine'],
          },
        ],
        include: ['src/**/*.vine'],
      }, null, 2),
    )

    writeFileSync(
      join(proj, 'src/Broken.vine'),
      `export function Broken() {
  const num: number = 'not-a-number'
  return vine\`
    <div>{{ doesNotExist }}</div>
  \`
}
`,
    )

    const res = runTs7(['-p', 'tsconfig.json', '--runExternalCode'], proj)
    const output = res.stdout + res.stderr

    expect(res.status).not.toBe(0)
    // Line 2: script type error TS2322 mapped to src/Broken.vine(2, ...)
    expect(output).toMatch(/src\/Broken\.vine\(2,\d+\): error TS2322:/)
    // Line 4: template expression error TS2304/TS2339 for `doesNotExist` mapped to src/Broken.vine(4, ...)
    expect(output).toMatch(/src\/Broken\.vine\(4,\d+\): error TS\d+:.*doesNotExist/)
  })

  it('confirms TS 7.1 rejects .vine.ts in contentMappers with TS18066', () => {
    const proj = join(workDir, 'reserved-ext-proj')
    mkdirSync(join(proj, 'src'), { recursive: true })

    writeFileSync(
      join(proj, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          noEmit: true,
          skipLibCheck: true,
        },
        contentMappers: [
          {
            package: '@vue-vine/content-mapper',
            extensions: ['.vine.ts'],
          },
        ],
        include: ['src/**/*.vine.ts'],
      }, null, 2),
    )

    writeFileSync(
      join(proj, 'src/App.vine.ts'),
      `export function App() { return vine\`<div />\` }\n`,
    )

    const res = runTs7(['-p', 'tsconfig.json', '--runExternalCode'], proj)
    const output = res.stdout + res.stderr

    expect(res.status).not.toBe(0)
    expect(output).toContain('TS18066')
  })
})
