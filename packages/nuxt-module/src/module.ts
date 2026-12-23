import type { Nuxt, NuxtPage } from '@nuxt/schema'
import type { PluginOption } from 'vite'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { defineNuxtModule } from '@nuxt/kit'
import { consola } from 'consola'
import { colorize } from 'consola/utils'
import { VineVitePlugin } from 'vue-vine/vite'

const VINE_FILE_RE = /\.vine$/
const LEGACY_VINE_TS_RE = /\.vine\.ts$/

const VINE_CONTENT_MAPPER_PACKAGE = '@vue-vine/content-mapper'

export type VinePluginOptions = NonNullable<Parameters<typeof VineVitePlugin>[0]>

interface ContentMapperEntry {
  package: string
  extensions: string[]
  options?: Record<string, unknown>
}

export interface ModuleOptions {
  /**
   * Compiler options forwarded to `VineVitePlugin`.
   */
  compilerOptions?: VinePluginOptions
}

function plur(count: number, plural: string, singular: string = '') {
  return count <= 1 ? singular : plural
}

function collectVinePages(
  pages: NuxtPage[],
  count: { sfc: number, vine: number },
) {
  for (const page of pages) {
    if (page.file && LEGACY_VINE_TS_RE.test(page.file)) {
      throw new Error(
        `[Vue Vine v2] ".vine.ts" is no longer supported in Vue Vine 2.0 (TypeScript 7.1 Content Mappers reject extensions ending in ".ts"). Please rename "${page.file}" to ".vine" or stay on vue-vine@1.7.x.`,
      )
    }
    if (page.file && VINE_FILE_RE.test(page.file)) {
      count.vine += 1
    }
    else if (page.file?.endsWith('.vue')) {
      count.sfc += 1
    }

    if (page.children?.length) {
      collectVinePages(page.children, count)
    }
  }
}

function addPages(pages: NuxtPage[]) {
  const count = { sfc: 0, vine: 0 }
  collectVinePages(pages, count)

  if (count.vine > 0) {
    consola.success(`
  Added ${count.vine} page${plur(count.vine, 's')} by ${colorize('blue', 'Vine (.vine)')},
  Added ${count.sfc} page${plur(count.sfc, 's')} by ${colorize('green', 'SFC (.vue)')}
  `.trim())
  }
}

function isContentMapperResolvable(rootDir: string): boolean {
  try {
    const req = createRequire(join(rootDir, 'package.json'))
    req.resolve(`${VINE_CONTENT_MAPPER_PACKAGE}/package.json`)
    return true
  }
  catch {
    return false
  }
}

function configureVineTransforms(nuxt: Nuxt) {
  // Include `.vine` files in Nuxt auto-imports transform (`unimport`).
  nuxt.options.imports.transform ||= {}
  nuxt.options.imports.transform.include ||= []
  nuxt.options.imports.transform.include.push(VINE_FILE_RE)

  // Include `.vine` files in Nuxt auto-imported components transform.
  if (nuxt.options.components && typeof nuxt.options.components === 'object') {
    nuxt.options.components.transform ||= {}
    nuxt.options.components.transform.include ||= []
    nuxt.options.components.transform.include.push(VINE_FILE_RE)
  }
}

function configureVineTypes(nuxt: Nuxt) {
  const hasContentMapper = isContentMapperResolvable(nuxt.options.rootDir)

  nuxt.hook('prepare:types', ({ tsConfig }) => {
    tsConfig.compilerOptions ||= {}
    tsConfig.compilerOptions.types ||= []
    if (!tsConfig.compilerOptions.types.includes('vue-vine/macros')) {
      tsConfig.compilerOptions.types.push('vue-vine/macros')
    }

    if (!hasContentMapper) {
      return
    }

    const configWithMappers = tsConfig as typeof tsConfig & {
      contentMappers?: ContentMapperEntry[]
    }
    configWithMappers.contentMappers ||= []
    if (!configWithMappers.contentMappers.some(mapper => mapper.package === VINE_CONTENT_MAPPER_PACKAGE)) {
      configWithMappers.contentMappers.push({
        package: VINE_CONTENT_MAPPER_PACKAGE,
        extensions: ['.vine'],
      })
    }
  })
}

export default defineNuxtModule<ModuleOptions>({
  meta: {
    name: '@vue-vine/nuxt',
    configKey: 'vueVineNuxtModule',
    compatibility: {
      nuxt: '>=4.0.0',
    },
  },
  defaults: {},
  setup(options, nuxt) {
    if (!nuxt.options.extensions.includes('.vine')) {
      nuxt.options.extensions.push('.vine')
    }

    configureVineTransforms(nuxt)
    configureVineTypes(nuxt)

    nuxt.hook('vite:extend', ({ config }) => {
      config.plugins = config.plugins || []
      config.plugins.unshift(VineVitePlugin(options.compilerOptions) as PluginOption)
    })

    nuxt.hook('pages:extend', pages => addPages(pages))
  },
})
