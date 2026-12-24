import type { UserConfig } from 'tsdown'
import { copyFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import process from 'node:process'
import { defineConfig } from 'tsdown'

const require = createRequire(import.meta.url)
const isDev = process.env.NODE_ENV === 'development'
const oxcWasmBindingEntry = require.resolve('@oxc-parser/binding-wasm32-wasip1')
const oxcWasmBinaryPath = join(dirname(oxcWasmBindingEntry), 'parser.wasm32-wasip1.wasm')

const plugins: UserConfig['plugins'] = [
  // Use the cross-platform WASI build of oxc-parser inside the bundled VS Code extension
  // so a single universal VSIX works across macOS, Windows, and Linux without native .node binaries.
  {
    name: 'oxc-parser-wasm',
    resolveId: {
      filter: {
        id: /^(?:oxc-parser|@oxc-parser\/binding-wasm32-wasip1)$/,
      },
      handler(id, importer) {
        if (id === '@oxc-parser/binding-wasm32-wasip1') {
          return { id: oxcWasmBindingEntry }
        }
        return {
          id: require.resolve('oxc-parser/src-js/wasm', { paths: importer ? [importer] : undefined }),
        }
      },
    },
    writeBundle(options) {
      if (options.dir) {
        copyFileSync(oxcWasmBinaryPath, join(options.dir, 'parser.wasm32-wasip1.wasm'))
      }
    },
  },
  {
    name: 'umd2esm',
    resolveId: {
      filter: {
        id: /^(vscode-.*-languageservice|vscode-languageserver-types|jsonc-parser)$/,
      },
      handler(path, importer) {
        const pathUmdMay = require.resolve(path, { paths: [importer!] })
        // Call twice the replace is to solve the problem of the path in Windows
        let pathEsm = pathUmdMay
          .replace('/umd/', '/esm/')
          .replace('\\umd\\', '\\esm\\')

        if (pathEsm.includes('vscode-uri')) {
          pathEsm = pathEsm
            .replace('/esm/index.js', '/esm/index.mjs')
            .replace('\\esm\\index.js', '\\esm\\index.mjs')
        }

        return { id: pathEsm }
      },
    },
  },

  // Mock ts-morph dependency for '@vue-vine/compiler',
  // in order to decrease the bundle size, because VSCode extension
  // doesn't need ts-morph to analyze props
  {
    name: 'mock-ts-morph',
    load: {
      filter: {
        id: /ts-morph/,
      },
      handler() {
        return {
          code: `module.exports = {}`,
          moduleType: 'js',
        }
      },
    },
  },
]

const sharedConfig: Partial<UserConfig> = {
  suppressWarnings: [
    /Could not resolve 'vscode'/,
    /Use of direct `eval` function is strongly discouraged/,
  ],
  deps: {
    onlyBundle: false,
    neverBundle: [
      'vscode',
    ],
  },
  minify: !isDev,
  sourcemap: isDev,
  define: {
    'process.env.NODE_ENV': '"production"',
  },
  plugins,
  inputOptions: {
    resolve: {
      conditionNames: ['vine', 'import'],
    },
  },
  outputOptions: {
    format: 'cjs',
  },
  dts: false,
}

const tsdownConfig: UserConfig[] = defineConfig(
  [
    {
      entry: {
        client: './src/index.ts',
        server: './node_modules/@vue-vine/language-server/src/index.ts',
      },
      ...sharedConfig,
    },
    // We need to generate this inside node_modules so VS Code can resolve it
    // Bundle src/typescript-plugin.ts -> node_modules/@vue-vine/typescript-plugin/index.js
    {
      entry: {
        index: 'src/typescript-plugin.ts',
      },
      outDir: 'node_modules/@vue-vine/typescript-plugin',
      clean: false,
      ...sharedConfig,
    },
  ],
)
export default tsdownConfig
