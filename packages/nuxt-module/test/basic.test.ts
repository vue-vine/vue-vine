import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { $fetch, setup, useTestContext } from '@nuxt/test-utils'
import { describe, expect, it } from 'vitest'

describe('nuxt module test', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/basic', import.meta.url)),
  })

  it('renders the index page with Vue Vine component', async () => {
    const html = await $fetch('/')
    expect(html).toContain('<div>basic</div>')
    expect(html).toContain('<div class="vine-nuxt-module-test"')
    expect(html).toContain('Vine Index Page')
  })

  it('includes component reactive state in SSR', async () => {
    const html = await $fetch('/')
    expect(html).toContain('Count: 0')
    expect(html).toContain('class="count"')
  })

  it('includes scoped styles', async () => {
    const html = await $fetch('/')
    expect(html).toMatch(/data-v-[a-f0-9]+/)
  })

  it('auto-imports .vine components and Nuxt composables inside .vine files', async () => {
    const html = await $fetch('/')
    expect(html).toContain('Badge: auto-from-sfc')
    expect(html).toContain('Badge: auto-from-vine-page')
  })

  it('scans and renders static and dynamic .vine pages', async () => {
    const aboutHtml = await $fetch('/about')
    expect(aboutHtml).toContain('Vine About Page')

    const userHtml = await $fetch('/users/42')
    expect(userHtml).toContain('User: 42')
  })

  it('generates tsconfig with vue-vine/macros types and .vine include globs', () => {
    const ctx = useTestContext()
    const buildDir = ctx.nuxt!.options.buildDir
    const appTsConfig = JSON.parse(readFileSync(`${buildDir}/tsconfig.app.json`, 'utf-8'))
    expect(appTsConfig.compilerOptions.types).toContain('vue-vine/macros')
    expect(appTsConfig.include.some((pattern: string) => pattern.endsWith('.vine'))).toBe(true)
  })
})
