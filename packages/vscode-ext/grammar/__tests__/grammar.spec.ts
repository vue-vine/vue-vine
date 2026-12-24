import type { LanguageRegistration } from 'shiki'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHighlighter } from 'shiki'
import { describe, expect, it } from 'vitest'
import { generateVineGrammars } from '../generate.ts'

const extensionRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

interface RawPattern {
  include?: string
  patterns?: RawPattern[]
  captures?: Record<string, { patterns?: RawPattern[] }>
  beginCaptures?: Record<string, { patterns?: RawPattern[] }>
  endCaptures?: Record<string, { patterns?: RawPattern[] }>
}

interface RawGrammar {
  scopeName: string
  patterns: RawPattern[]
  repository?: Record<string, RawPattern>
}

function collectLocalIncludes(node: RawPattern | undefined, out: Set<string>): void {
  if (!node) {
    return
  }
  if (node.include?.startsWith('#')) {
    out.add(node.include.slice(1))
  }
  for (const child of node.patterns ?? []) {
    collectLocalIncludes(child, out)
  }
  for (const map of [node.captures, node.beginCaptures, node.endCaptures]) {
    if (!map) {
      continue
    }
    for (const capture of Object.values(map)) {
      for (const child of capture.patterns ?? []) {
        collectLocalIncludes(child, out)
      }
    }
  }
}

function findTokenScopes(
  tokens: Array<Array<{ content: string, explanation?: Array<{ scopes: Array<{ scopeName: string }> }> }>>,
  needle: string,
): string[] {
  for (const line of tokens) {
    for (const tok of line) {
      if (tok.content.includes(needle)) {
        return tok.explanation?.flatMap(e => e.scopes.map(s => s.scopeName)) ?? []
      }
    }
  }
  return []
}

describe('monogram .vine TextMate grammars', () => {
  it('committed syntaxes/*.json match generated output', () => {
    const generated = generateVineGrammars()
    expect(Object.keys(generated).sort()).toEqual([
      'syntaxes/vine-inject.json',
      'syntaxes/vine-vue-template.json',
      'syntaxes/vine.tmLanguage.json',
      'syntaxes/vue-directives.json',
      'syntaxes/vue-interpolations.json',
    ])

    for (const [relPath, expected] of Object.entries(generated)) {
      const diskPath = path.join(extensionRoot, relPath)
      const actual = JSON.parse(readFileSync(diskPath, 'utf8'))
      expect(actual, `${relPath} is out of date; run pnpm --filter vue-vine-extension gen:grammar`).toEqual(expected)
    }
  })

  it('resolves all local #repository includes in generated grammars', () => {
    const generated = generateVineGrammars()
    for (const [relPath, raw] of Object.entries(generated)) {
      const grammar = raw as RawGrammar
      expect(grammar.scopeName, relPath).toBeTruthy()
      expect(Array.isArray(grammar.patterns), relPath).toBe(true)

      const refs = new Set<string>()
      for (const pat of grammar.patterns) {
        collectLocalIncludes(pat, refs)
      }
      for (const repoEntry of Object.values(grammar.repository ?? {})) {
        collectLocalIncludes(repoEntry, refs)
      }

      const repoKeys = new Set(Object.keys(grammar.repository ?? {}))
      for (const ref of refs) {
        expect(repoKeys.has(ref), `${relPath} references missing repository key #${ref}`).toBe(true)
      }
    }
  })

  it('tokenizes .vine TypeScript, vine/vine.vapor templates, Vue directives, interpolations, and vineStyle dialects', async () => {
    const generated = generateVineGrammars()
    const vineLang = {
      ...(generated['syntaxes/vine.tmLanguage.json'] as Record<string, unknown>),
      name: 'vine',
    } as unknown as LanguageRegistration
    const vineTemplateLang = {
      ...(generated['syntaxes/vine-vue-template.json'] as Record<string, unknown>),
      name: 'vine-vue-template',
    } as unknown as LanguageRegistration
    const vineInjectLang = {
      ...(generated['syntaxes/vine-inject.json'] as Record<string, unknown>),
      name: 'vine-inject',
      injectTo: ['source.ts', 'source.vine'],
    } as unknown as LanguageRegistration

    const highlighter = await createHighlighter({
      themes: ['vitesse-dark'],
      langs: ['typescript', 'css', 'scss', 'less', 'stylus', 'sass', 'postcss', vineLang, vineTemplateLang, vineInjectLang],
    })

    const sample = [
      'export function Demo() {',
      '  const title = vineProp.withDefault("hello")',
      '  vineStyle.scoped(scss`',
      '    .card { color: red; }',
      '  `)',
      '  vineStyle(`',
      '    .box { display: flex; }',
      '  `)',
      '  return vine`',
      '    <section class="card" v-if="title" :data-id="title" @click.prevent="onClick">',
      '      <ChildComp :[dynamicKey]="title" v-for="item in items" :key="item" />',
      '      <p>{{ title.toUpperCase() }}</p>',
      '      <span v-pre>{{ raw }}</span>',
      '    </section>',
      '  `',
      '}',
      'export function VaporDemo() {',
      '  return vine.vapor`<div>{{ 1 + 2 }}</div>`',
      '}',
    ].join('\n')

    const { tokens } = highlighter.codeToTokens(sample, {
      lang: 'vine' as Parameters<typeof highlighter.codeToTokens>[1]['lang'],
      theme: 'vitesse-dark',
      includeExplanation: true,
    })

    expect(findTokenScopes(tokens, 'vineProp')).toContain('support.name.macro.vine-prop.ts')
    expect(findTokenScopes(tokens, 'withDefault')).toContain('support.name.macro.decorator.vine-prop.ts')
    expect(findTokenScopes(tokens, 'vineStyle')).toContain('support.name.macro.vine-style.ts')
    expect(findTokenScopes(tokens, 'scss')).toContain('support.style.macro.vine-scss.ts')
    expect(findTokenScopes(tokens, 'color')).toContain('source.css.scss')
    expect(findTokenScopes(tokens, 'display')).toContain('source.css')
    expect(findTokenScopes(tokens, 'section')).toContain('entity.name.tag.vine-vue-template')
    expect(findTokenScopes(tokens, 'ChildComp')).toContain('support.class.component.vine-vue-template')
    expect(findTokenScopes(tokens, 'v-if')).toContain('keyword.control.conditional.vine-vue-template')
    expect(findTokenScopes(tokens, 'v-for')).toContain('keyword.control.loop.vine-vue-template')
    expect(findTokenScopes(tokens, 'prevent')).toContain('entity.other.attribute-name.vine-vue-template')
    expect(findTokenScopes(tokens, 'toUpperCase')).toContain('source.ts.embedded.html.vue')
    expect(findTokenScopes(tokens, 'raw')).toContain('meta.v-pre.vine-vue-template')
    expect(findTokenScopes(tokens, 'vapor')).toContain('entity.name.function.macro.vapor-tag.ts')

    // Top-level snippet (common in documentation) without enclosing function
    const topLevelSnippet = [
      'vineStyle(scss`',
      '  .foo {',
      '    color: red;',
      '  }',
      '`)',
    ].join('\n')
    const { tokens: topTokens } = highlighter.codeToTokens(topLevelSnippet, {
      lang: 'vine' as Parameters<typeof highlighter.codeToTokens>[1]['lang'],
      theme: 'vitesse-dark',
      includeExplanation: true,
    })
    expect(findTokenScopes(topTokens, 'vineStyle')).toContain('support.name.macro.vine-style.ts')
    expect(findTokenScopes(topTokens, 'scss')).toContain('support.style.macro.vine-scss.ts')
    expect(findTokenScopes(topTokens, 'color')).toContain('source.css.scss')

    highlighter.dispose()
  })
})
