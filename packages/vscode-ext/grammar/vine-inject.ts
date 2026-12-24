const TMLANGUAGE_SCHEMA = 'https://raw.githubusercontent.com/martinring/tmlanguage/master/tmlanguage.json'

export interface TextMateCapture {
  name: string
}

export interface TextMatePattern {
  name?: string
  contentName?: string
  begin?: string
  beginCaptures?: Record<string, TextMateCapture>
  end?: string
  endCaptures?: Record<string, TextMateCapture>
  patterns?: Array<TextMatePattern | { include: string }>
  include?: string
}

export interface TextMateGrammar {
  $schema: string
  name?: string
  scopeName: string
  injectionSelector?: string
  patterns: Array<TextMatePattern | { include: string }>
  repository?: Record<string, TextMatePattern>
}

interface StyleDialect {
  tag: string
  scope: string
}

const STYLE_DIALECTS: readonly StyleDialect[] = [
  { tag: 'css', scope: 'source.css' },
  { tag: 'scss', scope: 'source.css.scss' },
  { tag: 'sass', scope: 'source.sass' },
  { tag: 'less', scope: 'source.css.less' },
  { tag: 'stylus', scope: 'source.stylus' },
  { tag: 'postcss', scope: 'source.css.postcss' },
]

function createTaggedStylePattern({ tag, scope }: StyleDialect): TextMatePattern {
  return {
    contentName: scope,
    begin: `(vineStyle)(?:(\\.)(scoped))?(\\()(${tag})(\`)`,
    beginCaptures: {
      0: { name: `meta.name.function.macro.vine-${tag}.start.ts` },
      1: { name: 'support.name.macro.vine-style.ts' },
      2: { name: 'punctuation.accessor.ts' },
      3: { name: 'support.name.macro.decorator.vine-style-scoped.ts' },
      4: { name: 'meta.brace.round.ts' },
      5: { name: `support.style.macro.vine-${tag}.ts` },
      6: { name: `punctuation.definition.string.begin.vine-${tag}.ts` },
    },
    end: '(`)(?:\\s*)(\\))',
    endCaptures: {
      1: { name: `punctuation.definition.string.end.vine-${tag}.ts` },
      2: { name: 'meta.brace.round.ts' },
    },
    patterns: [
      { include: scope },
    ],
  }
}

export function createVineEntryGrammar(): TextMateGrammar {
  return {
    $schema: TMLANGUAGE_SCHEMA,
    name: 'Vue Vine',
    scopeName: 'source.vine',
    patterns: [
      { include: 'source.ts' },
    ],
  }
}

export function createVineInjectGrammar(): TextMateGrammar {
  return {
    $schema: TMLANGUAGE_SCHEMA,
    scopeName: 'source.vine-vue-template-inject',
    injectionSelector: 'L:source.vine -comment.line -comment.block, L:meta.function -comment.line -comment.block, L:meta.arrow.ts -comment.line -comment.block',
    patterns: [
      {
        name: 'source.vine-vue-template.embedded.ts',
        begin: 'vine(?:\\.)?(vapor)?(`)',
        beginCaptures: {
          0: { name: 'entity.name.function.macro.vine-template.ts' },
          1: { name: 'entity.name.function.macro.vapor-tag.ts' },
          2: { name: 'punctuation.definition.string.begin.vine-template.ts' },
        },
        end: '`',
        endCaptures: {
          0: { name: 'punctuation.definition.string.end.vine-template.ts' },
        },
        patterns: [
          { include: 'source.vine-vue-template' },
        ],
      },
      {
        name: 'source.vine-prop.with-decorator.embedded.ts',
        begin: '(vineProp)(?:(\\.)([\\w]+))?(\\()',
        beginCaptures: {
          1: { name: 'support.name.macro.vine-prop.ts' },
          2: { name: 'punctuation.accessor.ts' },
          3: { name: 'support.name.macro.decorator.vine-prop.ts' },
          4: { name: 'meta.brace.round.ts' },
        },
        end: '\\)',
        endCaptures: {
          0: { name: 'meta.brace.round.ts' },
        },
        patterns: [
          { include: 'source.ts' },
        ],
      },
      {
        begin: '(vineStyle)(?:(\\.)(import))(?:(\\.)(scoped))?(\\()',
        beginCaptures: {
          0: { name: 'meta.name.function.macro.vine-css.start.ts' },
          1: { name: 'support.name.macro.vine-style.ts' },
          2: { name: 'punctuation.accessor.ts' },
          3: { name: 'support.name.macro.decorator.vine-style-import.ts' },
          4: { name: 'punctuation.accessor.ts' },
          5: { name: 'support.name.macro.decorator.vine-style-scoped.ts' },
          6: { name: 'meta.brace.round.ts' },
        },
        end: '(?:\\s*)(\\))',
        endCaptures: {
          0: { name: 'meta.name.function.macro.vine-css.end.ts' },
          1: { name: 'meta.brace.round.ts' },
        },
        patterns: [
          { include: 'source.ts' },
        ],
      },
      {
        contentName: 'source.css',
        begin: '(vineStyle)(?:(\\.)(scoped))?(\\()(`)',
        beginCaptures: {
          0: { name: 'meta.name.function.macro.vine-css.start.ts' },
          1: { name: 'support.name.macro.vine-style.ts' },
          2: { name: 'punctuation.accessor.ts' },
          3: { name: 'support.name.macro.decorator.vine-style-scoped.ts' },
          4: { name: 'meta.brace.round.ts' },
          5: { name: 'punctuation.definition.string.begin.vine-css.ts' },
        },
        end: '(`)(?:\\s*)(\\))',
        endCaptures: {
          1: { name: 'punctuation.definition.string.end.vine-css.ts' },
          2: { name: 'meta.brace.round.ts' },
        },
        patterns: [
          { include: 'source.css' },
        ],
      },
      ...STYLE_DIALECTS.map(createTaggedStylePattern),
    ],
  }
}
