import type { VueCompilerOptions } from '@vue/language-core'
import type { ContentMapperDefinition } from 'ts-content-mapper'
import { getDefaultCompilerOptions } from '@vue/language-core'
import { transformVineFile } from './transform'

export interface VineContentMapperOptions {
  /** Vue target version (e.g. `3.5`, `3.6`). */
  target?: number
  /**
   * Enable editor language feature flags in span mappings.
   * Set to `false` for CLI-only type checking to emit smaller diagnostic-only mappings.
   * @default true
   */
  languageFeatures?: boolean
}

export interface VineContentMapperProjectState {
  vueCompilerOptions: VueCompilerOptions
  languageFeatures: boolean
}

/**
 * Create a TS 7.1 Content Mapper definition for Vue Vine (`.vine`) files.
 */
export function createVueVineContentMapper(): ContentMapperDefinition<
  VineContentMapperOptions,
  VineContentMapperProjectState
> {
  return {
    diagnosticSource: 'vue-vine',
    positionEncoding: 'utf-16',

    openProject(params) {
      const target = typeof params.options?.target === 'number'
        ? params.options.target
        : undefined
      const vueCompilerOptions = getDefaultCompilerOptions(target)
      const languageFeatures = params.options?.languageFeatures !== false

      return {
        project: {
          vueCompilerOptions,
          languageFeatures,
        },
      }
    },

    transform(params, context) {
      return transformVineFile(params.fileName, params.content, {
        vueCompilerOptions: context.project?.vueCompilerOptions,
        languageFeatures: context.project?.languageFeatures ?? true,
        positionEncoding: context.positionEncoding,
      })
    },
  }
}
