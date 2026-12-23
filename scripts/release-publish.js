import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, readdirSync, readFileSync, unlinkSync } from 'node:fs'
import { join, resolve } from 'node:path'
import process from 'node:process'

const ROOT_DIR = resolve(import.meta.dirname, '..')
const PACKAGES_DIR = join(ROOT_DIR, 'packages')
const CHANGESET_DIR = join(ROOT_DIR, '.changeset')
const EXPECTED_REPO_SLUG = 'vue-vine/vue-vine'
const REGISTRY_URL = 'https://registry.npmjs.org'

/**
 * Parse a SemVer 2.0 version string and extract its primary prerelease channel
 * (e.g. `1.8.0-beta.0` -> `beta`, `1.8.0` -> `null`).
 */
function parsePrereleaseChannel(version) {
  const match = /^\d+\.\d+\.\d+(?:-([0-9A-Za-z-]+)(?:\.[0-9A-Za-z-]+)*)?(?:\+.*)?$/.exec(version)
  if (!match) {
    return null
  }
  return match[1] ?? null
}

/**
 * Parse CLI arguments.
 */
function parseArgs(argv) {
  const args = {
    detect: false,
    dryRun: false,
    tag: 'auto',
    gitTag: '',
    eventName: process.env.GITHUB_EVENT_NAME ?? '',
    refName: process.env.GITHUB_REF_NAME ?? '',
    refType: process.env.GITHUB_REF_TYPE ?? '',
  }

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--detect') {
      args.detect = true
    }
    else if (arg === '--dry-run') {
      args.dryRun = true
    }
    else if (arg === '--tag' && argv[i + 1]) {
      args.tag = argv[++i]
    }
    else if (arg.startsWith('--tag=')) {
      args.tag = arg.slice('--tag='.length)
    }
    else if (arg === '--git-tag' && argv[i + 1]) {
      args.gitTag = argv[++i]
    }
    else if (arg.startsWith('--git-tag=')) {
      args.gitTag = arg.slice('--git-tag='.length)
    }
  }

  return args
}

/**
 * Check if there are pending Changesets markdown files in `.changeset/`.
 */
function hasPendingChangesets() {
  if (!existsSync(CHANGESET_DIR)) {
    return false
  }
  return readdirSync(CHANGESET_DIR).some(
    file => file.endsWith('.md') && file.toLowerCase() !== 'readme.md',
  )
}

/**
 * Discover all non-private publishable workspace packages under `packages/*`.
 */
function getPublishablePackages() {
  const packages = []
  for (const dir of readdirSync(PACKAGES_DIR).sort()) {
    const pkgPath = join(PACKAGES_DIR, dir, 'package.json')
    if (!existsSync(pkgPath)) {
      continue
    }
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8'))
    if (pkg.private || !pkg.name || !pkg.version) {
      continue
    }
    packages.push({
      dir,
      name: pkg.name,
      version: pkg.version,
      prereleaseChannel: parsePrereleaseChannel(pkg.version),
      repository: pkg.repository ?? null,
    })
  }
  return packages
}

/**
 * Check whether `<name>@<version>` already exists on the npm registry.
 */
async function isPublishedOnNpm(name, version) {
  const url = `${REGISTRY_URL}/${name}/${version}`
  const res = await fetch(url, { method: 'HEAD' })
  if (res.status === 200) {
    return true
  }
  if (res.status === 404) {
    return false
  }
  throw new Error(`Unexpected HTTP ${res.status} when checking ${url}`)
}

/**
 * Determine the npm dist-tag (`latest`, `beta`, `rc`, etc.) from CLI flags,
 * git tag, or unpublished package versions.
 */
function resolveDistTag(args, unpublished) {
  if (args.tag && args.tag !== 'auto') {
    return args.tag
  }

  // If triggered by a git tag like `v1.8.0-beta.0` or `v1.8.0`
  const gitTag = args.gitTag || (args.refType === 'tag' ? args.refName : '')
  if (gitTag) {
    const stripped = gitTag.replace(/^v/, '')
    const channel = parsePrereleaseChannel(stripped)
    return channel ?? 'latest'
  }

  // Infer from unpublished packages
  if (unpublished.length === 0) {
    return 'latest'
  }

  const channels = new Set(
    unpublished.map(pkg => pkg.prereleaseChannel ?? 'latest'),
  )
  if (channels.size === 1) {
    return [...channels][0]
  }

  throw new Error(
    `Mixed release channels detected among unpublished packages (${[...channels].join(', ')}). `
    + 'Pass an explicit --tag <channel> (e.g. --tag beta or --tag latest).',
  )
}

/**
 * Filter unpublished packages so a prerelease run never publishes stable versions
 * under a prerelease tag, and a stable run never publishes prerelease versions under `latest`.
 */
function filterEligiblePackages(unpublished, distTag) {
  if (distTag === 'latest') {
    return unpublished.filter(pkg => pkg.prereleaseChannel === null)
  }
  return unpublished.filter(pkg => pkg.prereleaseChannel !== null)
}

/**
 * Validate that every package has a `repository.url` matching the GitHub repo
 * (required for npm Trusted Publishing & provenance verification).
 */
function validateRepositoryMetadata(packages) {
  const invalid = []
  for (const pkg of packages) {
    const repoUrl = typeof pkg.repository === 'string'
      ? pkg.repository
      : pkg.repository?.url ?? ''
    if (!repoUrl.includes(EXPECTED_REPO_SLUG)) {
      invalid.push(`${pkg.name} (repository.url="${repoUrl}")`)
    }
  }
  if (invalid.length > 0) {
    throw new Error(
      `The following packages are missing a valid repository URL containing "${EXPECTED_REPO_SLUG}" `
      + `(required for npm Trusted Publishing provenance):\n  - ${invalid.join('\n  - ')}`,
    )
  }
}

function writeGitHubOutput(outputs) {
  const outputPath = process.env.GITHUB_OUTPUT
  if (!outputPath) {
    return
  }
  const lines = Object.entries(outputs).map(([key, value]) => `${key}=${value}`)
  appendFileSync(outputPath, `${lines.join('\n')}\n`)
}

function writeGitHubSummary(markdown) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY
  if (!summaryPath) {
    return
  }
  appendFileSync(summaryPath, `${markdown}\n`)
}

function formatPlanTable(packages, distTag, dryRun) {
  const rows = [
    `### npm Release Plan (${dryRun ? 'Dry Run' : 'Publish'} — dist-tag: \`${distTag}\`)`,
    '',
    '| Package | Version | npm Status | Action |',
    '| --- | --- | --- | --- |',
  ]

  for (const pkg of packages) {
    const status = pkg.published ? 'Already published' : 'Unpublished'
    let action = 'Skip (already published)'
    if (!pkg.published) {
      action = pkg.eligible
        ? (dryRun ? `Dry-run publish (\`${distTag}\`)` : `Publish (\`${distTag}\`)`)
        : `Skip (version channel mismatch for \`${distTag}\`)`
    }
    rows.push(`| \`${pkg.name}\` | \`${pkg.version}\` | ${status} | ${action} |`)
  }

  return rows.join('\n')
}

async function inspectWorkspace(args) {
  const packages = getPublishablePackages()
  const checked = await Promise.all(
    packages.map(async pkg => ({
      ...pkg,
      published: await isPublishedOnNpm(pkg.name, pkg.version),
    })),
  )

  const unpublished = checked.filter(pkg => !pkg.published)
  const distTag = resolveDistTag(args, unpublished)
  const eligible = filterEligiblePackages(unpublished, distTag)
  const eligibleNames = new Set(eligible.map(pkg => pkg.name))

  const annotated = checked.map(pkg => ({
    ...pkg,
    eligible: eligibleNames.has(pkg.name),
  }))

  return {
    packages: annotated,
    unpublished,
    eligible,
    distTag,
    isPrerelease: distTag !== 'latest',
    hasChangesets: hasPendingChangesets(),
  }
}

async function runDetect(args) {
  const plan = await inspectWorkspace(args)

  let action = 'noop'
  if (args.dryRun) {
    action = 'dry-run'
  }
  else if (args.eventName === 'push' && args.refType === 'branch') {
    if (plan.hasChangesets) {
      action = 'changeset-pr'
    }
    else if (plan.eligible.length > 0) {
      action = 'publish'
    }
  }
  else if (plan.eligible.length > 0) {
    action = 'publish'
  }

  const outputs = {
    action,
    dist_tag: plan.distTag,
    is_prerelease: String(plan.isPrerelease),
    has_changesets: String(plan.hasChangesets),
    has_unpublished: String(plan.eligible.length > 0),
    eligible_count: String(plan.eligible.length),
  }

  console.log('[release-detect]', JSON.stringify(outputs, null, 2))
  console.log(formatPlanTable(plan.packages, plan.distTag, args.dryRun))

  writeGitHubOutput(outputs)
  writeGitHubSummary(formatPlanTable(plan.packages, plan.distTag, args.dryRun))
}

async function runPublish(args) {
  const plan = await inspectWorkspace(args)
  console.log(formatPlanTable(plan.packages, plan.distTag, args.dryRun))

  if (plan.eligible.length === 0) {
    console.log('\n[release-publish] No eligible unpublished packages found. Nothing to publish.')
    writeGitHubSummary(formatPlanTable(plan.packages, plan.distTag, args.dryRun))
    return
  }

  validateRepositoryMetadata(plan.eligible)

  const isCI = process.env.GITHUB_ACTIONS === 'true'
  const childEnv = { ...process.env }

  // Prevent stale static tokens from silently bypassing npm OIDC Trusted Publishing
  if (isCI && !args.dryRun) {
    for (const tokenKey of ['NODE_AUTH_TOKEN', 'NPM_TOKEN']) {
      if (childEnv[tokenKey]) {
        console.warn(
          `[release-publish] WARNING: Stripping ${tokenKey} from environment so pnpm publish uses npm OIDC Trusted Publishing.`,
        )
        delete childEnv[tokenKey]
      }
    }
  }

  const pnpmArgs = []
  for (const pkg of plan.eligible) {
    pnpmArgs.push('--filter', pkg.name)
  }

  pnpmArgs.push(
    'publish',
    '--access',
    'public',
    '--no-git-checks',
    '--tag',
    plan.distTag,
  )

  if (args.dryRun) {
    pnpmArgs.push('--dry-run')
  }
  else {
    pnpmArgs.push('--report-summary')
    if (isCI) {
      pnpmArgs.push('--provenance')
    }
  }

  console.log(`\n[release-publish] Running: pnpm ${pnpmArgs.join(' ')}\n`)
  const result = spawnSync('pnpm', pnpmArgs, {
    cwd: ROOT_DIR,
    env: childEnv,
    stdio: 'inherit',
  })

  if (result.error) {
    throw result.error
  }
  if (result.status !== 0) {
    throw new Error(`pnpm publish exited with code ${result.status}`)
  }

  const summaryFile = join(ROOT_DIR, 'pnpm-publish-summary.json')
  let publishedSummaryMd = formatPlanTable(plan.packages, plan.distTag, args.dryRun)

  if (!args.dryRun && existsSync(summaryFile)) {
    try {
      const report = JSON.parse(readFileSync(summaryFile, 'utf-8'))
      const published = report.publishedPackages ?? []
      if (published.length > 0) {
        publishedSummaryMd += `\n\n### Published Packages (${published.length})\n\n`
        publishedSummaryMd += published.map(p => `- \`${p.name}@${p.version}\``).join('\n')
      }
    }
    finally {
      unlinkSync(summaryFile)
    }
  }

  writeGitHubSummary(publishedSummaryMd)
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.detect) {
    await runDetect(args)
  }
  else {
    await runPublish(args)
  }
}

main().catch((err) => {
  console.error('[release-publish] Error:', err)
  process.exit(1)
})
