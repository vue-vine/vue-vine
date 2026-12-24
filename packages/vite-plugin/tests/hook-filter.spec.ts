import type { Plugin } from 'vite'
import { describe, expect, it } from 'vitest'
import { vinePlugin } from '../src/index'

function getPlugin(): Plugin {
  const plugin = vinePlugin()
  if (!plugin || Array.isArray(plugin) || 'then' in plugin) {
    throw new Error('Expected vinePlugin() to return a single Plugin object')
  }
  return plugin
}

function toRegex(pattern: unknown): RegExp {
  if (!(pattern instanceof RegExp)) {
    throw new TypeError(`Expected RegExp filter, got ${String(pattern)}`)
  }
  return pattern
}

describe('vite:vue-vine Rolldown hook filters', () => {
  it('configures object-form transform hook with include/exclude id filter', () => {
    const plugin = getPlugin()
    expect(typeof plugin.transform).toBe('object')

    const transformHook = plugin.transform as {
      filter?: { id?: { include?: RegExp, exclude?: RegExp } }
      handler?: unknown
    }
    expect(typeof transformHook.handler).toBe('function')

    const include = toRegex(transformHook.filter?.id?.include)
    const exclude = toRegex(transformHook.filter?.id?.exclude)

    const shouldTransform = (id: string) => include.test(id) && !exclude.test(id)

    // Matches .vine files (for compilation) and legacy .vine.ts files (to emit migration error)
    expect(shouldTransform('/src/app.vine')).toBe(true)
    expect(shouldTransform('/src/app.vine.ts')).toBe(true)
    expect(shouldTransform('/src/app.vine?v=12345')).toBe(true)
    expect(shouldTransform('/src/app.vine.ts?t=67890&import')).toBe(true)

    // Excludes virtual style requests
    expect(shouldTransform('/src/app.vine?type=vine-style&scopeId=abc&index=0&lang=css&virtual.css')).toBe(false)
    expect(shouldTransform('/src/app.vine.ts?type=vine-style&scopeId=abc&index=0&lang=css&virtual.css')).toBe(false)
    expect(shouldTransform('/src/app.vine?foo=bar&type=vine-style&scopeId=abc')).toBe(false)
    expect(shouldTransform('/src/style.css?type=vine-style-external&vineFileId=/src/app.vine&scopeId=abc')).toBe(false)

    // Excludes non-vine modules (including node_modules)
    expect(shouldTransform('/src/main.ts')).toBe(false)
    expect(shouldTransform('/src/App.vue')).toBe(false)
    expect(shouldTransform('/src/styles.css')).toBe(false)
    expect(shouldTransform('/node_modules/vue/dist/vue.runtime.esm-bundler.js')).toBe(false)
    expect(shouldTransform('/src/my.vine.tsx')).toBe(false)
    expect(shouldTransform('/src/my.vine.js')).toBe(false)
  })

  it('configures object-form resolveId and load hooks with style query id filter', () => {
    const plugin = getPlugin()
    expect(typeof plugin.resolveId).toBe('object')
    expect(typeof plugin.load).toBe('object')

    const resolveIdHook = plugin.resolveId as { filter?: { id?: RegExp }, handler?: unknown }
    const loadHook = plugin.load as { filter?: { id?: RegExp }, handler?: unknown }

    expect(typeof resolveIdHook.handler).toBe('function')
    expect(typeof loadHook.handler).toBe('function')

    const resolveFilter = toRegex(resolveIdHook.filter?.id)
    const loadFilter = toRegex(loadHook.filter?.id)

    for (const filter of [resolveFilter, loadFilter]) {
      expect(filter.test('/src/app.vine?type=vine-style&scopeId=abc&index=0&lang=css&virtual.css')).toBe(true)
      expect(filter.test('/src/style.css?type=vine-style-external&vineFileId=/src/app.vine&scopeId=abc')).toBe(true)
      expect(filter.test('/src/app.vine?v=1&type=vine-style')).toBe(true)

      expect(filter.test('/src/app.vine')).toBe(false)
      expect(filter.test('/src/app.vine.ts')).toBe(false)
      expect(filter.test('/src/main.ts')).toBe(false)
      expect(filter.test('/node_modules/vue/index.mjs')).toBe(false)
      expect(filter.test('/src/app.vine?type=vine-style-other')).toBe(false)
    }
  })

  it('resolves virtual and external vine style requests in resolveId handler', async () => {
    const plugin = getPlugin()
    const resolveIdHandler = (plugin.resolveId as {
      handler: (id: string, importer?: string) => Promise<string | undefined>
    }).handler

    const virtualId = '/src/app.vine?type=vine-style&scopeId=abc&index=0&lang=css&virtual.css'
    await expect(resolveIdHandler(virtualId)).resolves.toBe(virtualId)

    const externalId = './styles/foo.css?type=vine-style-external&vineFileId=/src/app.vine&scopeId=abc'
    await expect(resolveIdHandler(externalId, '/workspace/src/app.vine')).resolves.toBe(
      '/workspace/src/styles/foo.css?type=vine-style-external&vineFileId=/src/app.vine&scopeId=abc',
    )

    await expect(resolveIdHandler('/src/main.ts')).resolves.toBeUndefined()
  })

  it('guards non-vine and style ids in transform handler for backward compatibility', async () => {
    const plugin = getPlugin()
    const transformHandler = (plugin.transform as {
      handler: (code: string, id: string) => Promise<unknown>
    }).handler

    await expect(transformHandler('export const x = 1', '/src/main.ts')).resolves.toBeUndefined()
    await expect(
      transformHandler('.a { color: red }', '/src/app.vine?type=vine-style&scopeId=abc&index=0'),
    ).resolves.toBeUndefined()
    await expect(
      transformHandler('.a { color: red }', '/src/app.vine?type=vine-style-external&scopeId=abc'),
    ).resolves.toBeUndefined()
  })

  it('throws a v2 migration error when transform encounters a legacy .vine.ts file', async () => {
    const plugin = getPlugin()
    const transformHandler = (plugin.transform as {
      handler: (code: string, id: string) => Promise<unknown>
    }).handler

    const expectedError = '[Vue Vine v2] ".vine.ts" is no longer supported in Vue Vine 2.0 (TypeScript 7.1 Content Mappers reject extensions ending in ".ts"). Please rename your files to ".vine" or stay on vue-vine@1.7.x.'

    await expect(
      transformHandler('export function App() { return vine`<div />` }', '/src/app.vine.ts'),
    ).rejects.toThrow(expectedError)

    await expect(
      transformHandler('export function App() { return vine`<div />` }', '/src/app.vine.ts?t=67890&import'),
    ).rejects.toThrow(expectedError)
  })
})
