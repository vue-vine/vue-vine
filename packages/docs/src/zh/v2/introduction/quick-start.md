# 快速开始（v2.0 Beta） {#get-started}

::: warning 🚨 Vue Vine v2 环境要求

<b>开始使用 Vue Vine v2 前，请确认项目满足以下前置条件：</b>

- <span class="hlmark">Vue 3.6+</span>（当前为 `3.6.0-rc.20+`，支持 Vapor 模式）。
- <span class="hlmark">TypeScript 7.1+</span>（`typescript@^7.1.2`），原生支持 Content Mapper。
- 使用独立的 <span class="hlmark">.vine</span> 文件后缀（v2 不再支持旧版 `.vine.ts`；若仍使用 Vue 3.5 + Volar，请留在 v1.7）。
- 官方支持 <span class="hlmark">Vite 8</span>、<span class="hlmark">Rsbuild 2 / Rspack 2</span> 与 <span class="hlmark">Nuxt 4</span>。

:::

欢迎体验 Vue Vine v2！在项目中安装 beta 依赖：

```bash
pnpm add -D vue-vine@beta @vue-vine/content-mapper@beta typescript@^7.1.2
pnpm add vue@^3.6.0-rc.20
```

## 配置 `tsconfig.json`（TS 7.1 Content Mapper） {#configure-tsconfig}

Vue Vine v2 基于 TypeScript 7.1 原生 **Content Mapper** 协议为 `.vine` 提供类型检查与 IDE 语言服务，不再依赖 Volar：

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

命令行类型检查直接执行：

```bash
tsc --noEmit --runExternalCode
```

## 安装 Vite 插件 {#install-vite-plugin}

在 `vite.config.ts` 中使用插件（自动启用 Vite 8 / Rolldown 原生 hook filter 优化）：

```ts [vite.config.ts]
import { VineVitePlugin } from 'vue-vine/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    VineVitePlugin(),
  ],
})
```

## 安装 Rsbuild 插件 {#install-rsbuild-plugin}

在 `rsbuild.config.ts` 中使用插件：

```ts [rsbuild.config.ts]
import { defineConfig } from '@rsbuild/core'
import { pluginVueVine } from 'vue-vine/rsbuild'

export default defineConfig({
  plugins: [
    pluginVueVine({
      // 可选的编译器选项
      // compilerOptions: { ... }
    }),
  ],
})
```

::: info 为什么推荐使用 Rsbuild 插件？
Rsbuild 插件会自动配置 `.vine` 文件的 loader、样式处理规则以及 Vue 运行时特性开关，开箱即用。
:::

## 安装 Rspack loader {#install-rspack-loader}

::: tip 提示
直接配置 `@vue-vine/rspack-loader` 属于进阶用法，适合有特殊需求、需要对 Rspack loader 管线进行更深度定制的场景；常规项目推荐直接使用上方的 Rsbuild 插件。
:::

```bash
pnpm add -D @vue-vine/rspack-loader@beta
```

在 `rspack.config.ts` 中匹配 `/\.vine$/`：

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

## 通过项目脚手架创建项目 {#create-project-with-cli}

一行命令生成开箱即用的 Vue Vine v2 项目模板（内置 `.vine` + Vue 3.6 + TS 7.1 Content Mapper）：

```bash
pnpx create-vue-vine@beta my-vine-project
```

## 安装 VS Code / Cursor 扩展 {#install-vscode-extension}

1. 在扩展市场安装 **Vue Vine** 扩展（v2.0+ pre-release），提供基于 Monogram 的 `.vine` 语法高亮、文件图标以及自动 Content Mapper 注册。
2. 在 VS Code / Cursor 中启用 **TypeScript 7 Native Preview**（`TypeScriptTeam.native-preview`），即可在 `.vine` 文件中获得完整的补全、悬浮提示、错误诊断与双向引用跳转。

<img width="320" alt="image" :src="'/vscode-ext-download.png'">

## 从 v1.7 迁移（`.vine.ts` → `.vine`） {#migrate-from-v1}

1. 将所有 `*.vine.ts` 重命名为 `*.vine`，并同步更新 `import` 路径中的后缀。
2. 升级 `vue` 至 `^3.6.0-rc.20`、`typescript` 至 `^7.1.2`，并将 `vue-vine` 相关包升级到 `2.0.0-beta.1`。
3. 在 `tsconfig.json` 中添加 `contentMappers` 配置注册 `@vue-vine/content-mapper`。
4. 将类型检查命令改为 `tsc --noEmit --runExternalCode`。

## 下一步 {#next-steps}

- **学习基础概念**：阅读[规范总览](../specification/overview)
- **探索宏函数**：查看[宏函数](../specification/macros)指南
- **状态管理**：了解 [Vibe](../specification/vibe)
- **周边生态**：查看[周边生态](./ecosystem.md)了解 Nuxt 4、ESLint 与构建工具集成
