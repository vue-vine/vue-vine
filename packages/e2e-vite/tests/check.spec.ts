import { execSync } from 'node:child_process'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const ANTFU_EDITOR_NOTICE = '[@antfu/eslint-config] Detected running in editor'

function removePlatformConflictLines(output: string) {
  return output.split('\n').map((line) => {
    const pathStartIndex = line.indexOf(['', 'packages', 'e2e-vite', ''].join(path.sep))
    if (pathStartIndex > -1) {
      return ''
    }
    if (line.includes(ANTFU_EDITOR_NOTICE)) {
      return ''
    }
    // Strip leading line:col from ESLint error lines (e.g. "  12:23  error  ..." → "error  ...")
    return line.replace(/^\s*\d+:\d+\s+/, '')
  }).filter(Boolean).join('\n')
}

describe('ts 7.1 typecheck and eslint check result', () => {
  const e2eTestDir = path.resolve(import.meta.dirname, '..')

  it('should find type errors', () => {
    let output = ''
    try {
      execSync('npm run check-types', {
        cwd: e2eTestDir,
        stdio: 'pipe',
        encoding: 'utf-8',
      })
    }
    catch (err: any) {
      output = err.stdout || err.stderr || ''
    }
    expect(output).toContain('tsc --noEmit --runExternalCode')
    const errorSampleLines = output
      .split('\n')
      .filter(line => line.startsWith('src/fixtures/error-samples/type-errors/'))
      .join('\n')
    expect(errorSampleLines).toMatchSnapshot()
  })

  it('should find lint errors', () => {
    let output = ''
    try {
      execSync('npm run check-lint', {
        cwd: e2eTestDir,
        stdio: 'pipe',
        encoding: 'utf-8',
      })
    }
    catch (err: any) {
      output = err.stdout || err.stderr || ''
    }
    expect(
      removePlatformConflictLines(output),
    ).toMatchSnapshot()
  })
})
