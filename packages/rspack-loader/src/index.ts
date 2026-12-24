import type { LoaderContext } from '@rspack/core'
import type {
  VineCompilerHooks,
  VineCompilerOptions,
} from '@vue-vine/compiler'
import {
  analyzeHMRPatch,
  compileVineTypeScriptFile,
  RspackRuntimeAdapter,
} from '@vue-vine/compiler'
import { getOrCreateGlobalContext } from './context'

const RE_LEGACY_VINE_TS = /\.vine\.ts$/
const LEGACY_VINE_TS_ERROR = '[Vue Vine v2] ".vine.ts" is no longer supported in Vue Vine 2.0 (TypeScript 7.1 Content Mappers reject extensions ending in ".ts"). Please rename your files to ".vine" or stay on vue-vine@1.7.x.'

export interface VineRspackLoaderOptions {
  compilerOptions?: VineCompilerOptions
}

export default function vineRspackLoader(
  this: LoaderContext<VineRspackLoaderOptions>,
  source: string,
): void {
  const callback = this.async()
  const { rootContext, resourcePath, resourceQuery } = this
  const options = this.getOptions()

  // If it's a style virtual module request, let it pass through
  // (will be handled by subsequent rules)
  if (resourceQuery.includes('vine-style')) {
    return callback(null, source)
  }

  // Normalize path for cross-platform consistency (Windows uses backslashes)
  const normalizedPath = resourcePath.replace(/\\/g, '/')

  if (RE_LEGACY_VINE_TS.test(normalizedPath)) {
    return callback(new Error(LEGACY_VINE_TS_ERROR))
  }

  // Detect development mode from loader context
  const isDevelopment = this.mode === 'development'

  // Get or create global compiler context
  const globalCtx = getOrCreateGlobalContext(rootContext, options.compilerOptions, isDevelopment)
  const { compilerCtx, tsMorphCache } = globalCtx

  // Configure Rspack adapter
  compilerCtx.options.runtimeAdapter = new RspackRuntimeAdapter()

  // Track if any errors occurred
  let hasCompilationError = false

  // Set up compiler hooks
  const compilerHooks: VineCompilerHooks = {
    getCompilerCtx: () => compilerCtx,
    getTsMorph: () => tsMorphCache,
    onError: (err) => {
      hasCompilationError = true
      this.emitError(new Error(err.full))
    },
    onWarn: warn => this.emitWarning(new Error(warn.full)),
    onBindFileCtx: (fileId, fileCtx) => {
      compilerCtx.fileCtxMap.set(fileId, fileCtx)
    },
  }

  // Read from cache during HMR
  let fileCtxCache
  if (this.hot && compilerCtx.fileCtxMap.has(normalizedPath)) {
    fileCtxCache = compilerCtx.fileCtxMap.get(normalizedPath)
    compilerCtx.isRunningHMR = true
  }

  // Compile
  const vineFileCtx = compileVineTypeScriptFile(
    source,
    normalizedPath,
    { compilerHooks, fileCtxCache },
    false, // SSR: not supported for now, can be passed via loader options later
  )

  // For HMR: analyze changes and set renderOnly/hmrCompFnsName
  if (this.hot && fileCtxCache) {
    const hmrPatchResult = analyzeHMRPatch(fileCtxCache, vineFileCtx)
    vineFileCtx.renderOnly = hmrPatchResult.renderOnly
    vineFileCtx.hmrCompFnsName = hmrPatchResult.hmrCompFnsName
  }

  // Add HMR code using runtime adapter
  if (this.hot) {
    const runtimeAdapter = compilerCtx.options.runtimeAdapter
    if (runtimeAdapter) {
      const hmrCode = runtimeAdapter.generateHMRCode({
        fileCtx: vineFileCtx,
        compFnCtx: vineFileCtx.vineCompFns[0], // Not used by Rspack adapter
        isDev: isDevelopment,
      })
      if (hmrCode) {
        vineFileCtx.fileMagicCode.append(hmrCode)
      }
    }
  }

  // If compilation errors occurred, fail the build
  if (hasCompilationError) {
    return callback(new Error(`Compilation failed for ${normalizedPath}`))
  }

  const code = vineFileCtx.fileMagicCode.toString()
  const map = vineFileCtx.fileMagicCode.generateMap({
    includeContent: true,
    hires: true,
    source: normalizedPath,
  })

  callback(null, code, map.toString())
}
