import type { LanguageRegistration, ThemeRegistration } from 'shiki'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import shikiPlugin from '@kawapress/plugin-shiki'
import { nagi } from 'kawapress/nagi'

const docsRoot = fileURLToPath(new URL('.', import.meta.url))
const syntaxesDir = resolve(docsRoot, '../vscode-ext/syntaxes')
const rockingVineThemePath = resolve(docsRoot, '../vscode-ext/themes/rocking-vine.json')

function loadRockingVineTheme(): ThemeRegistration {
  const raw = readFileSync(rockingVineThemePath, 'utf-8')
    .replace(/^\s*\/\/.*$/gm, '')
  return JSON.parse(raw) as ThemeRegistration
}

const rockingVineTheme = loadRockingVineTheme()

function loadMonogramGrammar(
  filename: string,
  extra: Partial<LanguageRegistration> = {},
): LanguageRegistration {
  const raw = JSON.parse(readFileSync(resolve(syntaxesDir, filename), 'utf-8')) as Record<string, unknown>
  return {
    ...raw,
    ...extra,
  } as unknown as LanguageRegistration
}

const vineGrammars: LanguageRegistration[] = [
  loadMonogramGrammar('vine.tmLanguage.json', {
    name: 'vine',
    aliases: ['vue-vine', 'vine-ts'],
  }),
  loadMonogramGrammar('vine-vue-template.json', {
    name: 'vine-vue-template',
  }),
  loadMonogramGrammar('vine-inject.json', {
    name: 'vine-inject',
    injectTo: ['source.ts', 'source.vine'],
  }),
]

const enSidebar = [
  {
    text: 'Introduction',
    items: [
      { text: 'Why Vine', link: '/introduction/why' },
      { text: 'Quick Start', link: '/introduction/quick-start' },
      { text: 'Ecosystem', link: '/introduction/ecosystem' },
    ],
  },
  {
    text: 'Specification',
    items: [
      { text: 'Overview', link: '/specification/overview' },
      { text: 'Props', link: '/specification/props' },
      { text: 'Macros', link: '/specification/macros' },
      { text: 'Vibe', link: '/specification/vibe' },
      { text: 'Enhanced Features', link: '/specification/enhanced' },
    ],
  },
]

const zhSidebar = [
  {
    text: '介绍',
    items: [
      { text: 'Why Vine', link: '/zh/introduction/why' },
      { text: '快速开始', link: '/zh/introduction/quick-start' },
      { text: '周边生态', link: '/zh/introduction/ecosystem' },
    ],
  },
  {
    text: '说明书',
    items: [
      { text: '总览', link: '/zh/specification/overview' },
      { text: 'Props', link: '/zh/specification/props' },
      { text: '宏函数', link: '/zh/specification/macros' },
      { text: 'Vibe', link: '/zh/specification/vibe' },
      { text: '附加功能', link: '/zh/specification/enhanced' },
    ],
  },
]

export default nagi({
  title: 'Vue Vine',
  description: 'Another style to write Vue.',
  srcDir: 'src',
  runtimePlugin: './theme/runtime-plugin.ts',
  vite: {
    resolve: {
      dedupe: ['vue', '@vue/server-renderer'],
    },
  },
  versions: {
    latest: 'v1.7',
    previous: [
      { path: 'v2', label: 'v2.0 (beta)' },
    ],
  },
  head: [
    ['link', { rel: 'apple-touch-icon', sizes: '180x180', href: '/favicons/apple-touch-icon.png' }],
    ['link', { rel: 'icon', type: 'image/png', sizes: '32x32', href: '/favicons/favicon-32x32.png' }],
    ['link', { rel: 'icon', type: 'image/png', sizes: '16x16', href: '/favicons/favicon-16x16.png' }],
    ['link', { rel: 'shortcut icon', href: '/favicons/favicon.ico' }],
    ['link', { rel: 'preconnect', href: 'https://fonts.googleapis.com' }],
    ['link', { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: 'true' }],
    ['link', { href: 'https://fonts.googleapis.com/css2?family=Figtree:wght@400;500;600;700&display=swap', rel: 'stylesheet' }],
    ['script', { 'defer': '', 'data-website-id': '4712c92a-d3bd-460a-941c-4315da9148f3', 'src': 'https://stats.dokduk.cc/script.js' }],
  ],
  plugins: [
    shikiPlugin({
      themes: {
        light: 'min-light',
        dark: rockingVineTheme as unknown as string,
      },
      langs: [
        'bash',
        'css',
        'diff',
        'html',
        'js',
        'json',
        'jsx',
        'less',
        'md',
        'postcss',
        'sass',
        'scss',
        'shell',
        'stylus',
        'ts',
        'tsx',
        'vue',
        'yaml',
      ],
      languages: vineGrammars,
      twoslash: false,
    }),
  ],
  themeConfig: {
    logo: {
      light: '/vine-logo.png',
      dark: '/vine-logo.png',
      alt: 'Vue Vine',
    },
    socialLinks: [
      { icon: 'github', link: 'https://github.com/vue-vine/vue-vine' },
    ],
  },
  locales: {
    root: {
      label: 'English',
      lang: 'en-US',
      themeConfig: {
        nav: [
          { text: 'Guide', link: '/introduction/quick-start', activeMatch: '/introduction/|/specification/' },
          {
            text: 'Playground',
            link: 'https://stackblitz.com/~/github.com/vue-vine/stackblitz-playground',
          },
        ],
        sidebar: {
          '/introduction/': enSidebar,
          '/specification/': enSidebar,
        },
        versionMenuLabel: 'Version',
        outdatedVersionNotice: 'You are reading the {label} preview docs (Vue 3.6 + .vine + TS 7.1). The current stable release is {latest}.',
        latestVersionLinkText: 'Switch to stable docs',
      },
    },
    zh: {
      label: '简体中文',
      lang: 'zh-CN',
      description: '换种方式写 Vue！',
      themeConfig: {
        nav: [
          { text: '指引', link: '/zh/introduction/quick-start', activeMatch: '/zh/introduction/|/zh/specification/' },
          {
            text: '演练场',
            link: 'https://stackblitz.com/~/github.com/vue-vine/stackblitz-playground',
          },
        ],
        sidebar: {
          '/zh/introduction/': zhSidebar,
          '/zh/specification/': zhSidebar,
        },
        versionMenuLabel: '切换版本',
        outdatedVersionNotice: '你正在阅读 {label} 预览版文档（Vue 3.6 + .vine + TS 7.1），当前稳定版本为 {latest}。',
        latestVersionLinkText: '切换到稳定版文档',
      },
    },
  },
})
