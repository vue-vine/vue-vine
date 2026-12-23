import type {
  VineCompilerHooks,
  VineCompilerOptions,
  VineFileCtx,
  VineProcessorLang,
  VineQuery,
} from '@vue-vine/compiler'
import type { TransformPluginContext } from 'rolldown'
import type { HmrContext, PluginOption, TransformResult } from 'vite'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import {
  compileVineStyle,
  compileVineTypeScriptFile,
  createCompilerCtx,
  createTsMorph,
  ViteRuntimeAdapter,
} from '@vue-vine/compiler'
import * as vite from 'vite'
import { createLogger, transformWithEsbuild } from 'vite'
import { QUERY_TYPE_STYLE, QUERY_TYPE_STYLE_EXTERNAL } from './constants'
import { vineHMR } from './hot-update'
import { parseQuery } from './parse-query'

type TsMorphCache = ReturnType<Required<VineCompilerHooks>['getTsMorph']>

const isTsFileRegex = /(?:\.[cm]?tsx?|\.vine)$/
const RE_VINE = /\.vine$/
const RE_LEGACY_VINE_TS = /\.vine\.ts$/
const RE_VINE_ID = /\.vine(?:\.ts)?(?:\?|$)/
const RE_VINE_STYLE_QUERY = /[?&]type=vine-style(?:-external)?(?:&|$)/
const LEGACY_VINE_TS_ERROR = '[Vue Vine v2] ".vine.ts" is no longer supported in Vue Vine 2.0 (TypeScript 7.1 Content Mappers reject extensions ending in ".ts"). Please rename your files to ".vine" or stay on vue-vine@1.7.x.'

function isVineFile(filePath: string): boolean {
  return RE_VINE.test(filePath)
}

function createVinePlugin(options: VineCompilerOptions = {}): PluginOption {
  const compilerCtx = createCompilerCtx({
    ...options,
    envMode: options.envMode ?? (process.env.NODE_ENV || 'development'),
    inlineTemplate: options.inlineTemplate ?? process.env.NODE_ENV === 'production',
    runtimeAdapter: new ViteRuntimeAdapter(),
  })

  const panicOnCompilerError = (pluginContext: TransformPluginContext | null | undefined) => {
    if (compilerCtx.vineCompileErrors && compilerCtx.vineCompileErrors.length > 0) {
      const allErrMsg = compilerCtx.vineCompileErrors
        .map(diagnositc => diagnositc.full)
        .join('\n')
      compilerCtx.vineCompileErrors.length = 0
      pluginContext?.error(`Vue Vine compilation failed:\n${allErrMsg}`)
    }
  }

  let transformPluginContext: TransformPluginContext
  let tsMorphCache: TsMorphCache

  const compilerHooks: VineCompilerHooks = {
    getCompilerCtx: () => compilerCtx,
    getTsMorph: () => tsMorphCache,
    onError: errMsg => compilerCtx.vineCompileErrors.push(errMsg),
    onWarn: warnMsg => compilerCtx.vineCompileWarnings.push(warnMsg),
    onBindFileCtx: (fileId, fileCtx) => compilerCtx.fileCtxMap.set(fileId, fileCtx),
    onEnd: () => panicOnCompilerError(transformPluginContext),
  }

  const runCompileScript = async (sourceCode: string, fileId: string, ssr: boolean): Promise<Partial<TransformResult>> => {
    let fileCtxCache: undefined | VineFileCtx
    if (compilerCtx.isRunningHMR) {
      fileCtxCache = compilerCtx.fileCtxMap.get(fileId)
    }
    const vineFileCtx = compileVineTypeScriptFile(
      sourceCode,
      fileId,
      {
        compilerHooks,
        fileCtxCache,
      },
      ssr,
    )

    // Print all warnings
    const warnLogger = createLogger('warn')
    if (compilerCtx.vineCompileWarnings.length > 0) {
      for (const warn of compilerCtx.vineCompileWarnings) {
        warnLogger.warn(warn.full)
      }
    }
    compilerCtx.vineCompileWarnings.length = 0

    // Inject `import.meta.hot.accept` using runtime adapter
    const isDev = compilerCtx.options.envMode !== 'production'
    const runtimeAdapter = compilerCtx.options.runtimeAdapter
    if (runtimeAdapter) {
      const hmrCode = runtimeAdapter.generateHMRCode({
        fileCtx: vineFileCtx,
        compFnCtx: vineFileCtx.vineCompFns[0], // Not used by Vite adapter
        isDev,
      })
      if (hmrCode) {
        vineFileCtx.fileMagicCode.append(hmrCode)
      }
    }

    // Since we skipped using vite:esbuild built-in plugin to transform .vine files,
    // we need to transform them manually here.
    if (vite.rolldownVersion) {
      const transformResult = await vite.transformWithOxc(
        vineFileCtx.fileMagicCode.toString(),
        fileId,
        {
          lang: 'ts',
          target: 'esnext',
          sourcemap: true,
        },
        vineFileCtx.fileMagicCode.generateMap({
          includeContent: true,
          hires: true,
          source: fileId,
        }),
      )

      return transformResult as TransformResult
    }

    const jsOutput = await transformWithEsbuild(
      vineFileCtx.fileMagicCode.toString(),
      fileId,
      {
        loader: 'ts',
        target: 'esnext',
      },
      vineFileCtx.fileMagicCode.generateMap({
        includeContent: true,
        hires: true,
        source: fileId,
      }),
    )

    return jsOutput
  }
  const runCompileStyle = async (
    styleSource: string,
    query: VineQuery,
    vineFileId: string,
  ) => {
    const { code: compiled } = await compileVineStyle(
      compilerCtx,
      {
        vineFileId,
        source: styleSource,
        isScoped: query.scoped,
        scopeId: query.scopeId,
        preprocessLang: query.lang as VineProcessorLang,
      },
    )
    return compiled
  }

  return {
    name: 'vite:vue-vine',
    enforce: 'pre',
    config(config) {
      if (!config.oxc) {
        config.oxc = {}
      }

      // @vitejs/plugin-vue-jsx enables Oxc's TypeScript transform for all .ts
      // files. Keep Vine files intact until this plugin has compiled its macros.
      const existing = config.oxc.exclude
      config.oxc.exclude = [
        ...(existing ? (Array.isArray(existing) ? existing : [existing]) : []),
        RE_VINE,
      ]

      return config
    },
    resolveId: {
      filter: {
        id: RE_VINE_STYLE_QUERY,
      },
      async handler(id, importer) {
        const { filePath, query } = parseQuery(id)

        // serve vine style requests as virtual modules
        if (query.type === QUERY_TYPE_STYLE) {
          return id
        }

        // External style: resolve relative path to absolute path
        if (query.type === QUERY_TYPE_STYLE_EXTERNAL && importer) {
          const importerDir = path.dirname(importer)
          const absolutePath = path.resolve(importerDir, filePath)
          const queryStr = id.slice(id.indexOf('?'))
          return `${absolutePath}${queryStr}`
        }
      },
    },
    load: {
      filter: {
        id: RE_VINE_STYLE_QUERY,
      },
      async handler(id) {
        const { filePath, query } = parseQuery(id)
        if (query.type === QUERY_TYPE_STYLE && query.scopeId) {
          const fullFileId = compilerCtx.fileCtxMap.has(`${filePath}.vine`)
            ? `${filePath}.vine`
            : compilerCtx.fileCtxMap.has(filePath)
              ? filePath
              : `${filePath}.vine`
          const styleSource = compilerCtx.fileCtxMap
            .get(fullFileId)
            ?.styleDefine
            ?.[query.scopeId]
            ?.[query.index]
            ?.source ?? ''
          const compiledStyle = await runCompileStyle(
            styleSource,
            query,
            fullFileId,
          )
          return compiledStyle
        }
        else if (
          query.type === QUERY_TYPE_STYLE_EXTERNAL
          && query.scopeId
          && query.vineFileId
        ) {
          const styleSource = await readFile(filePath, 'utf-8')
          const compiledStyle = await runCompileStyle(
            styleSource,
            query,
            query.vineFileId,
          )

          return compiledStyle
        }
      },
    },
    transform: {
      filter: {
        id: {
          include: RE_VINE_ID,
          exclude: RE_VINE_STYLE_QUERY,
        },
      },
      async handler(code, fileId, opt) {
        const ssr = opt?.ssr === true
        const { filePath, query } = parseQuery(fileId)
        if (
          query.type === QUERY_TYPE_STYLE
          || query.type === QUERY_TYPE_STYLE_EXTERNAL
        ) {
          return
        }

        if (RE_LEGACY_VINE_TS.test(filePath)) {
          if (typeof this?.error === 'function') {
            this.error(LEGACY_VINE_TS_ERROR)
          }
          throw new Error(LEGACY_VINE_TS_ERROR)
        }

        if (!isVineFile(filePath)) {
          return
        }

        // eslint-disable-next-line ts/no-this-alias
        transformPluginContext = this

        if (!tsMorphCache) {
          const { tsConfigPath } = compilerHooks.getCompilerCtx().options.tsMorphOptions ?? {}
          tsMorphCache = createTsMorph({
            fileId,
            tsConfigPath,
          })
        }

        return runCompileScript(code, fileId, ssr)
      },
    },
    async handleHotUpdate(ctx: HmrContext) {
      // - Before executing HMR, TypeScript project (by ts-morph) should be updated
      //   to make sure the latest type information is available
      // - If the updating file is not a TypeScript or .vine file, then don't need to use ts-morph
      try {
        if (tsMorphCache && isTsFileRegex.test(ctx.file)) {
          // Update the source file in the project to reflect the latest changes.
          // `.vine` files are mirrored in ts-morph under `${fileId}.ts`.
          const { project } = tsMorphCache
          const isRawVineFile = ctx.file.endsWith('.vine')
          const virtualFileId = isRawVineFile ? `${ctx.file}.ts` : ctx.file
          let sourceFile = project.getSourceFile(virtualFileId)

          if (!sourceFile) {
            // Handle new files: add them to the ts-morph project
            sourceFile = isRawVineFile
              ? project.createSourceFile(virtualFileId, await ctx.read(), { overwrite: true })
              : project.addSourceFileAtPath(ctx.file)

            // Ensure the new file is also in Vite's module graph
            const moduleNode = ctx.server.moduleGraph.getModuleById(ctx.file)
            if (!moduleNode) {
              await ctx.server.moduleGraph.ensureEntryFromUrl(ctx.file)
            }
          }
          else {
            // Update existing file content
            const updatedContent = await ctx.read()
            sourceFile.replaceWithText(updatedContent)
          }
          // Project's type checker will automatically update with the new content
        }
      }
      catch (err) {
        this.error(`[vue vine] Error on ts-morph action: ${err instanceof Error ? err.message : String(err)}`)
      }

      const affectedModules = await vineHMR(ctx, compilerCtx, compilerHooks)
      return affectedModules
    },
  }
}

export {
  createVinePlugin as vinePlugin,
}
