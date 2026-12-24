# Get started (v2.0 Beta)

::: warning 🚨 Prerequisites for Vue Vine v2

<b>Before starting with Vue Vine v2, make sure your project meets these requirements:</b>

- <span class="hlmark">Vue 3.6+</span> (currently `3.6.0-rc.20+`, with Vapor mode support).
- <span class="hlmark">TypeScript 7.1+</span> (`@typescript/native` / `typescript@^7.1.2`) with native Content Mapper support.
- <span class="hlmark">.vine</span> file extension (v2 drops legacy `.vine.ts` files — stay on v1.7 if you need `.vine.ts` + Vue 3.5 + Volar).
- Official integrations for <span class="hlmark">Vite 8</span>, <span class="hlmark">Rsbuild 2 / Rspack 2</span>, and <span class="hlmark">Nuxt 4</span>.

:::

Welcome to Vue Vine v2! Install the beta packages in your project:

```bash
pnpm add -D vue-vine@beta @vue-vine/content-mapper@beta typescript@^7.1.2
pnpm add vue@^3.6.0-rc.20
```

## Configure `tsconfig.json` (TS 7.1 Content Mapper)

Vue Vine v2 uses TypeScript 7.1's native **Content Mapper** protocol for `.vine` files — no Volar language server required for type checking or IDE TypeScript features:

```json [tsconfig.json]
{
  "compilerOptions": {
    "target": "ESNext",
    "jsx": "preserve",
    "jsxImportSource": "vue",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "types": ["vue-vine/macros", "vite/client"],
    "strict": true,
    "skipLibCheck": true
  },
  "contentMappers": [
    {
      "package": "@vue-vine/content-mapper",
      "extensions": [".vine"]
    }
  ],
  "include": ["src/**/*.ts", "src/**/*.vine"]
}
```

Run type checking from the CLI with:

```bash
tsc --noEmit --runExternalCode
```

## Install Vite plugin

Use the plugin in `vite.config.ts` (uses Vite 8 / Rolldown native hook filters automatically):

```ts [vite.config.ts]
import { VineVitePlugin } from 'vue-vine/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    VineVitePlugin(),
  ],
})
```

## Install Rsbuild plugin

Use the plugin in `rsbuild.config.ts`:

```ts [rsbuild.config.ts]
import { defineConfig } from '@rsbuild/core'
import { pluginVueVine } from 'vue-vine/rsbuild'

export default defineConfig({
  plugins: [
    pluginVueVine({
      // Optional compiler options
      // compilerOptions: { ... }
    }),
  ],
})
```

::: info Why use the Rsbuild plugin?
The Rsbuild plugin automatically configures `.vine` loaders, style processing rules, and Vue runtime feature flags via DefinePlugin.
:::

## Install Rspack loader

::: tip
Directly configuring `@vue-vine/rspack-loader` is intended for advanced use cases where you need deeper customization over Rspack's loader pipeline. For most projects, we recommend using the Rsbuild plugin above.
:::

```bash
pnpm add -D @vue-vine/rspack-loader@beta
```

Configure the loader in `rspack.config.ts` matching `/\.vine$/`:

```ts [rspack.config.ts]
import { defineConfig } from '@rspack/cli'
import { rspack } from '@rspack/core'

const targets = ['last 2 versions', '> 0.2%', 'not dead']

export default defineConfig({
  module: {
    rules: [
      {
        test: /\.vine$/,
        resourceQuery: { not: [/vine-style/] },
        use: [
          {
            loader: 'builtin:swc-loader',
            options: {
              jsc: {
                parser: { syntax: 'typescript' },
              },
              env: { targets },
            },
          },
          {
            loader: '@vue-vine/rspack-loader',
          },
        ],
      },
      {
        resourceQuery: /vine-style/,
        use: [
          {
            loader: '@vue-vine/rspack-loader/style-loader',
          },
        ],
        type: 'css',
      },
    ],
  },
  plugins: [
    new rspack.DefinePlugin({
      __VUE_OPTIONS_API__: JSON.stringify(true),
      __VUE_PROD_DEVTOOLS__: JSON.stringify(false),
      __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: JSON.stringify(false),
    }),
  ],
})
```

## Create project with CLI

Scaffold a ready-to-run Vue Vine v2 project (`.vine` + Vue 3.6 + TS 7.1 Content Mapper):

```bash
pnpx create-vue-vine@beta my-vine-project
```

## Install VS Code / Cursor extension

1. Install the **Vue Vine** extension (pre-release v2.0+) for `.vine` Monogram syntax highlighting, file icons, and automatic Content Mapper registration.
2. Enable **TypeScript 7 Native Preview** (`TypeScriptTeam.native-preview`) in VS Code / Cursor so TypeScript 7.1 powers completions, hover, diagnostics, and bidirectional navigation on `.vine` files.

<img width="339" alt="image" :src="'/vscode-ext-download.png'">

## Migrating from v1.7 (`.vine.ts` → `.vine`)

1. Rename all `*.vine.ts` files to `*.vine` and update import specifiers accordingly.
2. Upgrade `vue` to `^3.6.0-rc.20`, `typescript` to `^7.1.2`, and `vue-vine` packages to `2.0.0-beta.1`.
3. Add `@vue-vine/content-mapper` to `contentMappers` in `tsconfig.json`.
4. Update your type-check script to `tsc --noEmit --runExternalCode`.

## Next steps

- **Learn the fundamentals**: Read the [Specification](../specification/overview)
- **Explore macros**: Check out the [Macros](../specification/macros) guide
- **State management**: Discover [Vibe](../specification/vibe)
- **Ecosystem**: See [Ecosystem](./ecosystem.md) for Nuxt 4, ESLint, and bundler integrations
