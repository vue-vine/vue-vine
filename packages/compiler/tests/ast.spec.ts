import type {
  ExportDefaultDeclaration,
  Function,
  Identifier,
  VariableDeclaration,
} from '../src/ast'
import { describe, expect, it } from 'vitest'
import {
  findVineCompFnDecls,
  getLeadingBlockComments,
  getNodeLocation,
  getTemplateElementContentRange,
  isDescendant,
  isVineMacroOf,
  parseVineSource,
  walkIdentifiers,
} from '../src/ast'

function parseForTest(content: string) {
  return parseVineSource(content)
}

describe('find Vine function component declarations', () => {
  it('should be able to find out all Vine component function', () => {
    const content = `
const Caculator = (props: { expr: string }) => {
  return vine\`
    <div class="blog-post">
      {{ expr }} = {{ eval(expr) }}
    </div>
  \`
}

export default function App() {
  const expr = ref('1 + 1')
  return vine\`
    <input class="input-box" type="text" v-model="title" />
    <BlogPost expr={{ expr }} />
  \`
}
`
    const root = parseForTest(content)

    const foundVCFs = findVineCompFnDecls(root)
    expect(foundVCFs).toHaveLength(2)
    expect(((foundVCFs[0] as VariableDeclaration).declarations[0]?.id as Identifier).name).toBe('Caculator')
    expect(((foundVCFs[1] as ExportDefaultDeclaration).declaration as Function).id?.name).toBe('App')
  })
})

// issue#100
describe('function component can simply return vine template', () => {
  it('should recongnize a simple function component', () => {
    const content = `const App = () => vine\`<div>Hello Vine</div>\``
    const root = parseForTest(content)
    const foundVCFs = findVineCompFnDecls(root)
    expect(foundVCFs).toHaveLength(1)
    expect(((foundVCFs[0] as VariableDeclaration).declarations[0]?.id as Identifier).name).toBe('App')
  })
})

describe('isDescendant function', () => {
  it('should return true when node and potentialDescendant are the same', () => {
    const root = parseForTest('a')
    const node = root.program.body[0]
    expect(isDescendant(node, node)).toBe(true)
  })

  it('should return true when potentialDescendant is a descendant of node', () => {
    const root = parseForTest('function a() { b = 2 }')
    const fn = root.program.body[0] as Function
    const exprStmt = fn.body!.body[0]
    const assignExpr = (exprStmt as { expression: { left: Identifier } }).expression
    const descendant = assignExpr.left
    expect(isDescendant(root.program, descendant)).toBe(true)
  })

  it('should return false when potentialDescendant is not a descendant of node', () => {
    const root1 = parseForTest('function a() { c = 2 }')
    const root2 = parseForTest('b')
    const otherNode = root2.program.body[0]
    expect(isDescendant(root1.program, otherNode)).toBe(false)
  })
})

describe('vine ast operations and search helpers', () => {
  it('isVineMacroOf', () => {
    const getCall = (code: string) => {
      const root = parseForTest(code)
      return (root.program.body[0] as { expression: any }).expression
    }
    expect(isVineMacroOf('vineProp')(getCall('vineProp()'))).toBe(true)
    expect(isVineMacroOf('vineProp')(getCall('vineProp.validator()'))).toBe(true)
    expect(isVineMacroOf('vineProp')(getCall('vineProp.default()'))).toBe(true)
    expect(isVineMacroOf('vineStyle')(getCall('vineStyle.scoped()'))).toBe(true)
  })

  it('recovers component declaration on IDE incomplete code while preserving offsets', () => {
    const incompleteDot = `export function App() {\n  const title = vineProp.\n  return vine\`<div>hi</div>\`\n}`
    const root1 = parseForTest(incompleteDot)
    const decls1 = findVineCompFnDecls(root1)
    expect(decls1).toHaveLength(1)

    const incompleteParen = `export function App() {\n  const title = vineProp(\n  return vine\`<div>hi</div>\`\n}`
    const root2 = parseForTest(incompleteParen)
    const decls2 = findVineCompFnDecls(root2)
    expect(decls2).toHaveLength(1)
  })

  it('computes TemplateElement inner content range, lazy SourceLocation, and leading block comments', () => {
    const code = `/** Prop doc */\nconst x = vine\`<div>ok</div>\``
    const root = parseForTest(code)
    const varDecl = root.program.body[0] as VariableDeclaration
    const tagged = varDecl.declarations[0].init as any
    const quasi = tagged.quasi.quasis[0]
    const [start, end] = getTemplateElementContentRange(quasi)
    expect(code.slice(start, end)).toBe('<div>ok</div>')

    const loc = getNodeLocation({ originCode: code, fileId: 'test.vine.ts' }, varDecl)
    expect(loc?.start).toEqual({ line: 2, column: 0, index: 16 })

    const comments = getLeadingBlockComments(root.comments, code, varDecl.start)
    expect(comments).toHaveLength(1)
    expect(comments[0].value).toBe('* Prop doc ')
  })

  it('walkIdentifiers tracks block-scoped declarations and ESTree Property forms', () => {
    const collectRefs = (exprCode: string) => {
      const root = parseForTest(`(${exprCode})`)
      const expr = (root.program.body[0] as { expression: any }).expression
      const refs: string[] = []
      walkIdentifiers(expr, id => refs.push(id.name))
      return refs
    }

    // Block-local variable shadowing a hoisted binding
    expect(collectRefs(`(v: string) => { const count = v.length; return count > 0 }`)).toEqual([])

    // Block-local FunctionDeclaration & ClassDeclaration + un-shadowing after inner block
    expect(collectRefs(`() => {
      {
        const count = helper()
        function helper() { return new Box() }
        class Box {}
        void count
      }
      return count + outer
    }`)).toEqual(['count', 'outer'])

    // ESTree Property shorthand, non-shorthand, computed, method, and destructuring
    expect(collectRefs(`() => {
      const { a: local } = source
      return { foo, bar: baz, [key]: val, method() { return local + ext } }
    }`)).toEqual(['source', 'foo', 'baz', 'key', 'val', 'ext'])
  })
})
