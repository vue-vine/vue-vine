import { Buffer } from 'node:buffer'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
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

    workDir = realpathSync(mkdtempSync(join(tmpdir(), 'vue-vine-cm-ts7-')))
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
      rmSync(workDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 })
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

  it('supports vineEmits bidirectional refs and vineStyle.import path completion via TS 7.1 LSP', async () => {
    const proj = join(workDir, 'emits-lsp-proj')
    mkdirSync(join(proj, 'src/styles'), { recursive: true })
    writeFileSync(join(proj, 'src/styles/app.css'), '.demo { color: red; }\n')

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

    writeFileSync(join(proj, 'src/entry.ts'), `import './EmitsLsp.vine'\n`)
    writeFileSync(join(proj, 'src/env.d.ts'), `declare module '*.css'\n`)

    const source = `import { ref } from 'vue'

function ChildByTypes() {
  const emits = vineEmits<{
    foo: [string]
  }>()
  return vine\`
    <button @click="emits('foo', '111')">types</button>
  \`
}

function ChildByNames() {
  const emits = vineEmits(['bar'])
  return vine\`
    <button @click="emits('bar', '222')">names</button>
  \`
}

export function Parent() {
  const count = ref(0)
  const onEvent = (val: any) => {
    if (val) count.value++
  }
  return vine\`
    <div>
      <ChildByTypes @foo="onEvent" />
      <ChildByNames @bar="onEvent" />
    </div>
  \`
}
`
    const filePath = join(proj, 'src/EmitsLsp.vine')
    writeFileSync(filePath, source)

    const proc = spawn(process.execPath, [getTs7BinPath(), '--lsp', '--stdio'], { cwd: proj })
    let buf = Buffer.alloc(0)
    const pending = new Map<number, (val: any) => void>()
    let nextId = 1

    const send = (msg: unknown) => {
      const payload = JSON.stringify(msg)
      proc.stdin.write(`Content-Length: ${Buffer.byteLength(payload)}\r\n\r\n${payload}`)
    }
    const request = (method: string, params: unknown) => {
      const id = nextId++
      return new Promise<any>((resolveReq) => {
        pending.set(id, resolveReq)
        send({ jsonrpc: '2.0', id, method, params })
      })
    }

    proc.stdout.on('data', (chunk: Buffer) => {
      buf = Buffer.concat([buf, chunk])
      while (true) {
        const idx = buf.indexOf('\r\n\r\n')
        if (idx === -1) {
          break
        }
        const header = buf.subarray(0, idx).toString('utf-8')
        const match = /Content-Length:\s*(\d+)/i.exec(header)
        if (!match) {
          break
        }
        const len = Number(match[1])
        if (buf.length < idx + 4 + len) {
          break
        }
        const body = buf.subarray(idx + 4, idx + 4 + len).toString('utf-8')
        buf = buf.subarray(idx + 4 + len)
        const msg = JSON.parse(body)
        if (msg.id !== undefined && msg.method) {
          if (msg.method === 'workspace/configuration') {
            send({ jsonrpc: '2.0', id: msg.id, result: msg.params.items.map(() => ({})) })
          }
          else {
            send({ jsonrpc: '2.0', id: msg.id, result: null })
          }
        }
        else if (msg.id !== undefined && pending.has(msg.id)) {
          pending.get(msg.id)!(msg.result)
          pending.delete(msg.id)
        }
      }
    })

    try {
      const rootUri = pathToFileURL(workDir).href
      const docUri = pathToFileURL(filePath).href
      await request('initialize', {
        processId: process.pid,
        rootUri,
        capabilities: { workspace: { configuration: true } },
        initializationOptions: { runExternalCode: true },
      })
      send({ jsonrpc: '2.0', method: 'initialized', params: {} })
      send({
        jsonrpc: '2.0',
        method: 'textDocument/didOpen',
        params: {
          textDocument: { uri: docUri, languageId: 'vine', version: 1, text: source },
        },
      })

      const lines = source.split('\n')
      const posOf = (line1: number, token: string) => ({
        line: line1 - 1,
        character: lines[line1 - 1].indexOf(token) + 1,
      })
      const toLines = (res: any) =>
        (Array.isArray(res) ? res : res ? [res] : [])
          .map((loc: any) => (loc.range ?? loc.targetSelectionRange).start.line + 1)
          .sort((a: number, b: number) => a - b)

      // Forward Go-to-Definition: @foo (line 26) -> foo (line 5), @bar (line 27) -> 'bar' (line 13)
      const defFoo = await request('textDocument/definition', {
        textDocument: { uri: docUri },
        position: posOf(26, 'foo'),
      })
      expect(toLines(defFoo)).toContain(5)

      const defBar = await request('textDocument/definition', {
        textDocument: { uri: docUri },
        position: posOf(27, 'bar'),
      })
      expect(toLines(defBar)).toContain(13)

      // Reverse Find References: foo (line 5) -> finds @foo (line 26)
      const refsFoo = await request('textDocument/references', {
        textDocument: { uri: docUri },
        position: posOf(5, 'foo'),
        context: { includeDeclaration: true },
      })
      expect(toLines(refsFoo)).toContain(26)

      // Reverse Find References: 'bar' (line 13) -> finds emits('bar') (line 15) and @bar (line 27)
      const refsBar = await request('textDocument/references', {
        textDocument: { uri: docUri },
        position: posOf(13, 'bar'),
        context: { includeDeclaration: true },
      })
      expect(toLines(refsBar)).toContain(15)
      expect(toLines(refsBar)).toContain(27)

      // External style import: path completion & Go-to-Definition on vineStyle.import.scoped(...)
      const styleFilePath = join(proj, 'src/StyleImport.vine')
      const styleSource = `export function Styled() {\n  vineStyle.import.scoped('./styles/app.css')\n  return vine\`<div class="demo" />\`\n}\n`
      writeFileSync(styleFilePath, styleSource)
      const styleUri = pathToFileURL(styleFilePath).href
      send({
        jsonrpc: '2.0',
        method: 'textDocument/didOpen',
        params: {
          textDocument: { uri: styleUri, languageId: 'vine', version: 1, text: styleSource },
        },
      })
      const styleDef = await request('textDocument/definition', {
        textDocument: { uri: styleUri },
        position: { line: 1, character: styleSource.split('\n')[1].indexOf('app.css') + 2 },
      })
      const styleDefUris = (Array.isArray(styleDef) ? styleDef : styleDef ? [styleDef] : []).map((d: any) => d.uri)
      expect(styleDefUris.some((u: string) => u.endsWith('/src/styles/app.css'))).toBe(true)

      const editingStyleSource = styleSource.replace('./styles/app.css', './styles/')
      send({
        jsonrpc: '2.0',
        method: 'textDocument/didChange',
        params: {
          textDocument: { uri: styleUri, version: 2 },
          contentChanges: [{ text: editingStyleSource }],
        },
      })
      const styleComp = await request('textDocument/completion', {
        textDocument: { uri: styleUri },
        position: { line: 1, character: editingStyleSource.split('\n')[1].indexOf('./styles/') + './styles/'.length },
      })
      const compLabels = (styleComp?.items ?? styleComp ?? []).map((item: any) => item.label)
      expect(compLabels).toContain('app.css')
    }
    finally {
      const exited = new Promise<void>((resolveExit) => {
        if (proc.exitCode !== null || proc.killed) {
          resolveExit()
          return
        }
        proc.once('close', () => resolveExit())
        setTimeout(resolveExit, 2000)
      })
      proc.kill()
      await exited
    }
  }, 30_000)
})
