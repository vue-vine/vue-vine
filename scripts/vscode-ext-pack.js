import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import process from 'node:process'
import semver from 'semver'
import { removeTypeScriptPluginSourcemap } from './remove-sourcemap.js'
import { useCatalogSemverSwitcher } from './utils/catalog-semver.js'
import { colorful } from './utils/color-str.js'

const workspaceYamlPath = resolve(
  import.meta.dirname,
  '../pnpm-workspace.yaml',
)
const vscodeExtPackageJSONPath = resolve(
  import.meta.dirname,
  '../packages/vscode-ext/package.json',
)

function runSpawnSync(cmd, args) {
  const result = spawnSync(cmd, args, {
    stdio: 'inherit',
  })
  if (result.error) {
    throw result.error
  }
  if (result.status !== 0) {
    throw new Error(`Command failed (${result.status}): ${cmd} ${args.join(' ')}`)
  }
}

const { replace, revert } = useCatalogSemverSwitcher(
  workspaceYamlPath,
  vscodeExtPackageJSONPath,
)

async function publish({ preRelease = false, target = 'both' } = {}) {
  console.log(
    colorful(
      '[Vue Vine VSCode Ext Publish] VSCode extension package.json catalogs has been replaced with semver.',
      ['green', 'bold'],
    ),
  )

  const extraArgs = preRelease ? ['--', '--pre-release'] : []

  if (target === 'both' || target === 'vsce') {
    runSpawnSync('pnpm', ['--filter', 'vue-vine-extension', 'run', 'publish:ext', ...extraArgs])
  }
  if (target === 'both' || target === 'ovsx') {
    runSpawnSync('pnpm', ['--filter', 'vue-vine-extension', 'run', 'publish:osvx', ...extraArgs])
  }
}

async function pack({ preRelease = false } = {}) {
  const extraArgs = preRelease ? ['--', '--pre-release'] : []
  runSpawnSync('pnpm', ['--filter', 'vue-vine-extension', 'run', 'pack:ext', ...extraArgs])
  console.log(
    colorful(
      '[Vue Vine VSCode Ext Pack] Extension pack has been created.',
      ['green', 'bold'],
    ),
  )
}

async function run() {
  const isBumpPack = process.argv.includes('--bump')
  const isBumpMinor = process.argv.includes('--minor')
  const isBumpMajor = process.argv.includes('--major')

  const replaceOptions = {
    depVersionReplacer: ({ pkgName, packageJSON }) => {
      if (pkgName === '@types/vscode') {
        return packageJSON.engines.vscode
      }
    },
  }

  const bumpType = (
    isBumpPack
      ? 'patch'
      : isBumpMinor
        ? 'minor'
        : isBumpMajor
          ? 'major'
          : null
  )
  if (bumpType) {
    replaceOptions.pkgVersionReplacer = ({ packageJSON }) => {
      return semver.inc(packageJSON.version, bumpType)
    }
  }

  const args = process.argv.slice(2)
  const preRelease = args.includes('--pre-release')
  const targetArg = args.find(arg => arg.startsWith('--target='))
  const target = targetArg ? targetArg.slice('--target='.length) : 'both'

  replace(replaceOptions)

  try {
    if (args.includes('publish')) {
      await publish({ preRelease, target })
    }
    else if (args.includes('pack')) {
      await pack({ preRelease })
    }
  }
  finally {
    revert()
    console.log(
      colorful(
        '[Vue Vine VSCode Ext Publish] VSCode extension package.json catalogs has been reverted.',
        ['green', 'bold'],
      ),
    )
  }
}

// Must remove sourcemap before pack
removeTypeScriptPluginSourcemap()

run().catch((err) => {
  console.error(
    colorful(
      '[Vue Vine VSCode Ext Publish] Operation failed.',
      ['red', 'bold'],
    ),
  )
  console.error(err)
  process.exit(1)
})
