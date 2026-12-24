import {
  adjacent,
  alt,
  anyChar,
  defineGrammar,
  many,
  noneOf,
  notFollowedBy,
  oneOf,
  opt,
  optPattern,
  plus,
  range,
  rule,
  seq,
  star,
  token,
} from 'monogram/api'
import {
  tokens as H,
  elements as htmlElements,
  markup as htmlMarkup,
  scopes as htmlScopes,
  markupRules,
  scriptEmbed,
  styleValuePatterns,
} from 'monogram/grammars/html'

const word = oneOf(range('A', 'Z'), range('a', 'z'), range('0', '9'), '_')
const space = oneOf('\t', '\n', '\f', '\r', ' ')
const { Name, VoidName, AttrValue, UnquotedValue, Text, RawText, Comment, Doctype } = H

// Directive name (`v-model`, `v-show`, etc.) declared before AttrPart so it wins ties.
const DirName = token(seq('v-', plus(noneOf(space, '/', '>', '=', '<', ':', '.'))))
const AttrPart = token(seq(oneOf(range('a', 'z'), range('A', 'Z'), '_'), star(oneOf(word, '-'))))
const DynArg = token(seq('[', star(noneOf(']', space, '/', '>', '=', '<')), ']'))
const BracketName = token(seq('[', star(noneOf(space, '/', '>', '=', '<', '.'))))
const Generic = token(seq(
  noneOf(space, '/', '>', '=', '<', range('a', 'z'), range('A', 'Z'), '_', ':', '.', '@', '#', '['),
  star(noneOf(space, '/', '>', '=', '<', '.', '[')),
))
const Modifier = token(plus(noneOf(space, '/', '>', '=', '<', '.')))
const AttrName = token(plus(noneOf(space, '/', '>', '=', '<', '\0')), { scope: 'entity.other.attribute-name' })
const Interpolation = token(seq('{{', star(anyChar(), { greedy: false }), '}}'), { scope: 'expression.embedded' })

const Value = rule(() => [['=', alt(AttrValue, UnquotedValue)]])
const DynamicArg = rule(() => [[DynArg, many(adjacent, alt(AttrPart, DirName, Generic, DynArg, ':', '@', '#'))]])
const Arg = rule(() => [
  DynamicArg,
  [
    alt(AttrPart, DirName, Generic, ':', '@', '#'),
    many(adjacent, alt(AttrPart, DirName, Generic, DynArg, ':', '@', '#')),
  ],
])
const Shorthand = rule(() => [':', '@', '.'])
const SlotRest = rule(() => [['.', many(adjacent, alt('.', Modifier))]])
const DirHead = rule(() => [
  ['v-slot', opt(adjacent, ':', opt(adjacent, Arg)), opt(adjacent, SlotRest)],
  [DirName, opt(adjacent, ':', opt(adjacent, Arg))],
  [Shorthand, opt(adjacent, Arg)],
  ['#', opt(adjacent, Arg), opt(adjacent, SlotRest)],
])
const Modifiers = () => opt(adjacent, '.', many(adjacent, alt('.', Modifier)))

const Directive = rule(() => [[DirHead, Modifiers(), opt(Value)]], {
  scope: 'meta.attribute.directive',
})
const Control = rule(
  () => [[
    alt('v-if', 'v-else-if', 'v-else', 'v-for'),
    opt(adjacent, ':', opt(adjacent, Arg)),
    Modifiers(),
    opt(Value),
  ]],
  {
    scope: 'meta.attribute.directive.control',
  },
)
const PlainAttr = rule(() => [[AttrName, opt('=', alt(AttrValue, UnquotedValue))]])
const Attr = rule(() => [
  Control,
  Directive,
  [
    AttrPart,
    many(adjacent, alt(AttrPart, DirName, Generic, DynArg, BracketName, Modifier, ':', '.', '@', '#')),
    opt(Value),
  ],
  [
    alt(Generic, DynArg),
    many(adjacent, alt(AttrPart, DirName, Generic, DynArg, BracketName, Modifier, ':', '.', '@', '#')),
    opt(Value),
  ],
])

const { Element, Node, Document } = markupRules({
  TagName: Name,
  Attr,
  text: [Interpolation, Doctype],
  rawText: [RawText],
})

const tsExpressionEmbed = {
  language: 'source.ts',
  include: 'source.ts#expression',
  scope: 'source.ts.embedded.html.vue',
}

const injectTo = ['source.vine-vue-template']

function withoutOptionalEnds<T extends { optionalEndTags?: unknown }>({ optionalEndTags: _, ...facts }: T) {
  return facts
}

export const vineTemplateGrammar: ReturnType<typeof defineGrammar> = defineGrammar({
  name: 'vine-vue-template',
  displayName: 'Vine Vue Template',
  scopeName: 'source.vine-vue-template',
  tokens: {
    Name,
    VoidName,
    DirName,
    AttrPart,
    DynArg,
    BracketName,
    Generic,
    Modifier,
    Interpolation,
    AttrName,
    AttrValue,
    UnquotedValue,
    Text,
    RawText,
    Comment,
    Doctype,
  },
  rules: {
    Value,
    DynamicArg,
    Arg,
    Shorthand,
    SlotRest,
    DirHead,
    Directive,
    Control,
    Attr,
    PlainAttr,
    Node,
    Element,
    Document,
  },
  entry: Document,
  scopes: {
    ...htmlScopes,
    'keyword.control.loop': ['v-for'],
    'keyword.control.conditional': ['v-if', 'v-else-if', 'v-else'],
    'punctuation.definition.interpolation.begin': ['{{'],
    'punctuation.definition.interpolation.end': ['}}'],
    'punctuation.separator.key-value': ['[', ']'],
  },
  contextualScopes: [
    { literal: ':', within: Shorthand, scope: 'punctuation.attribute-shorthand.bind' },
    { literal: '.', within: Shorthand, scope: 'punctuation.attribute-shorthand.bind' },
    { literal: '@', within: Shorthand, scope: 'punctuation.attribute-shorthand.event' },
    { literal: '#', within: DirHead, scope: 'punctuation.attribute-shorthand.slot' },
    { literal: ':', within: [DirHead, Control], scope: 'punctuation.separator.key-value' },
    { literal: ':', within: [Arg, DynamicArg], scope: 'punctuation.attribute-shorthand.bind' },
    { literal: '.', within: [Directive, Control], scope: 'punctuation.attribute-shorthand.bind' },
    { token: DirName, within: [DirHead, Arg, DynamicArg], scope: 'entity.other.attribute-name' },
    { token: AttrPart, within: [Arg, DynamicArg], scope: 'entity.other.attribute-name' },
    { token: Modifier, within: [Directive, Control], scope: 'entity.other.attribute-name' },
    { literal: 'v-slot', within: DirHead, scope: 'entity.other.attribute-name' },
    { literal: '.', within: SlotRest, scope: 'entity.other.attribute-name' },
    { token: Comment, within: Document, scope: 'comment.block.vine-vue-template' },
  ],
  elements: {
    ...htmlElements,
    tagTokens: [
      { token: 'AttrValue', after: '=' },
      { token: 'UnquotedValue', after: '=' },
      { token: 'Modifier', after: '.', inner: true },
    ],
    textTokens: [{ token: 'Comment' }, { token: 'Doctype' }, { token: 'Interpolation' }],
    voidTags: { ...htmlElements.voidTags!, ignoreCase: false },
    rawText: [{ tags: ['script', 'style'], token: 'RawText' }],
    inert: {
      attributeName: seq('v-pre', optPattern(oneOf(':', '.'), star(noneOf(space, '/', '>', '=')))),
      attributeRule: 'PlainAttr',
      textTokens: [{ token: 'Comment' }, { token: 'Doctype' }],
      highlight: { scope: 'meta.v-pre' },
    },
    highlight: {
      tagName: [
        { match: seq('template', notFollowedBy(noneOf(space, '/', '>'))), scope: 'entity.name.tag', withName: true },
        // Preserve `support.class.component` for capitalized Vue components (used by Rocking Vine theme).
        { match: range('A', 'Z'), scope: 'support.class.component' },
      ],
    },
  },
  embeds: [
    scriptEmbed,
    { token: RawText, tag: ['style'], language: 'source.css' },
    { token: AttrValue, when: { sibling: AttrPart, text: seq('on', plus(word)) }, language: 'source.js', string: true },
    {
      token: AttrValue,
      when: { sibling: AttrPart, text: 'style' },
      language: 'source.css.embedded.html.vue',
      valueScope: 'source.css.embedded.html.vue',
      valuePatterns: styleValuePatterns,
      scope: 'meta.attribute.style',
    },
    { token: AttrValue, within: Directive, ...tsExpressionEmbed },
    { token: UnquotedValue, within: Directive, ...tsExpressionEmbed },
    { token: AttrValue, within: Control, ...tsExpressionEmbed },
    { token: UnquotedValue, within: Control, ...tsExpressionEmbed },
    { token: DynArg, within: DynamicArg, ...tsExpressionEmbed },
    { token: Interpolation, ...tsExpressionEmbed },
  ],
  markup: { ...withoutOptionalEnds(htmlMarkup), language: 'vine-vue-template' },
  manifest: {
    embeddedLanguages: {
      'source.ts': 'typescript',
      'source.ts.embedded.html.vue': 'typescript',
    },
    injections: [
      {
        scopeName: 'source.vine-vue-template.interpolations',
        repoKey: 'vue-interpolations',
        contribute: [{ inert: true }, 'Interpolation'],
        injectTo,
        selector: [
          { scope: 'text.pug', excludes: ['comment', 'string.comment'] },
          { scope: 'text.html.derivative', excludes: ['comment.block'] },
          { scope: 'text.html.markdown', excludes: ['comment.block'] },
        ],
      },
      {
        scopeName: 'source.vine-vue-template.directives',
        repoKey: 'vue-directives',
        contribute: [{ embed: 'style' }, 'Control', 'Directive'],
        injectTo,
        selector: [
          {
            scope: 'meta.tag',
            excludes: [
              'meta.attribute',
              'meta.ng-binding',
              'entity.name.tag.pug',
              'attribute_value',
              'source.tsx',
              'source.js.jsx',
            ],
          },
          { scope: 'meta.element', excludes: ['meta.attribute'] },
        ],
      },
    ],
  },
})

export default vineTemplateGrammar
