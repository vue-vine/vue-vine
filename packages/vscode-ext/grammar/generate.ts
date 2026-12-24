import { writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { generateInjections, generateTmLanguage } from 'monogram/textmate'
import { createVineEntryGrammar, createVineInjectGrammar } from './vine-inject.ts'
import vineTemplateGrammar from './vine-template.monogram.ts'

const INJECTION_FILENAMES: Record<string, string> = {
  'source.vine-vue-template.directives': 'syntaxes/vue-directives.json',
  'source.vine-vue-template.interpolations': 'syntaxes/vue-interpolations.json',
}

export function generateVineGrammars(): Record<string, unknown> {
  const artifacts: Record<string, unknown> = {
    'syntaxes/vine.tmLanguage.json': createVineEntryGrammar(),
    'syntaxes/vine-inject.json': createVineInjectGrammar(),
    'syntaxes/vine-vue-template.json': generateTmLanguage(vineTemplateGrammar),
  }

  for (const injection of generateInjections(vineTemplateGrammar).files) {
    const relPath = INJECTION_FILENAMES[injection.scopeName]
    if (!relPath) {
      throw new Error(`Unexpected injection scopeName: ${injection.scopeName}`)
    }
    artifacts[relPath] = injection
  }

  return artifacts
}

function writeVineGrammars(): void {
  const extensionRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  for (const [relPath, content] of Object.entries(generateVineGrammars())) {
    const outPath = path.join(extensionRoot, relPath)
    writeFileSync(outPath, `${JSON.stringify(content, null, 2)}\n`)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  writeVineGrammars()
}
