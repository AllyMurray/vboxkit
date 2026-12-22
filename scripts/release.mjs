import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFileSync, appendFileSync, readdirSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { basename, join } from 'node:path'
const repo = 'AllyMurray/vboxkit'
const registry = 'https://registry.npmjs.org/'
const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8' }).trim()
const digest = (bytes) => 'sha512-' + createHash('sha512').update(bytes).digest('base64')

const api = (endpoint) => JSON.parse(run('gh', ['api', 'repos/' + repo + '/' + endpoint]))
const versionPattern = /^0\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
const changeset = (file) => file.endsWith('.md') && file !== 'README.md'

export function pushOperation(previous, current, pending, consumed) {
  assert.match(current, versionPattern)
  if (previous === current) return pending ? 'prepare' : 'skip'
  assert.match(previous, versionPattern)
  const [, minor, patch] = previous.split('.').map(Number)
  const [, nextMinor, nextPatch] = current.split('.').map(Number)
  assert.ok(nextMinor > minor || (nextMinor === minor && nextPatch > patch), 'Release version must increase')
  assert.ok(consumed && !pending, 'Release must consume the pending changesets')
  return 'stage'
}

// Only the push workflow assembles and tests a cross-platform archive.
export async function waitForCi(sha, lookup = api, wait = delay) {
  assert.match(sha, /^[a-f0-9]{40}$/)
  const endpoint = 'actions/workflows/ci.yml/runs?branch=main&event=push&head_sha=' + sha
  for (let attempt = 0; attempt < 160; attempt++) {
    const ci = lookup(endpoint).workflow_runs.find(
      (run) => run.head_sha === sha && run.head_branch === 'main' && run.event === 'push',
    )
    if (ci?.status === 'completed') {
      assert.equal(ci.conclusion, 'success', 'Merged commit failed CI, see ' + ci.html_url)
      return String(ci.id)
    }
    await wait(15000)
  }
  throw new Error('Timed out waiting for main CI. Retry staging with its successful run ID.')
}

async function plan(env) {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
  let { OPERATION: operation, RUN_ID: id, BEFORE_SHA: before } = env
  let docs = operation === 'finalize'
  if (env.GITHUB_EVENT_NAME === 'push') {
    assert.match(before, /^[a-f0-9]{40}$/)
    const first = /^0+$/.test(before)
    const previous = first ? pkg.version : JSON.parse(run('git', ['show', before + ':package.json'])).version
    const pending = readdirSync('.changeset').some(changeset)
    const consumed =
      !first &&
      run('git', ['diff', '--diff-filter=D', '--name-only', before, 'HEAD', '--', '.changeset/'])
        .split('\n')
        .some((file) => changeset(basename(file)))
    operation = pushOperation(previous, pkg.version, pending, consumed)
    docs =
      first ||
      Boolean(
        run('git', [
          'diff',
          '--name-only',
          before,
          'HEAD',
          '--',
          'docs-site/',
          '.github/workflows/deploy-docs.yml',
        ]),
      )
    id = operation === 'stage' ? await waitForCi(env.GITHUB_SHA) : ''
  } else {
    assert.equal(env.GITHUB_EVENT_NAME, 'workflow_dispatch')
    assert.ok(['inspect', 'stage', 'finalize'].includes(operation))
    assert.equal(env.VERSION, pkg.version)
  }
  assert.match(pkg.version, versionPattern)
  if (['inspect', 'stage', 'finalize'].includes(operation)) assert.match(id, /^[1-9]\d*$/)
  appendFileSync(
    env.GITHUB_OUTPUT,
    'operation=' + operation + '\nversion=' + pkg.version + '\nrun_id=' + id + '\ndocs=' + docs + '\n',
  )
}

export function checkCandidate(env, runInfo, head, manifest, jobs) {
  assert.ok(['push', 'workflow_dispatch'].includes(env.GITHUB_EVENT_NAME))
  assert.equal(env.GITHUB_REPOSITORY, repo)
  assert.equal(env.GITHUB_REF, 'refs/heads/main')
  assert.equal(env.GITHUB_SHA, head, 'Release must use the current main commit')
  assert.equal(runInfo.path, '.github/workflows/ci.yml')
  assert.equal(runInfo.event, 'push')
  assert.equal(runInfo.head_branch, 'main')
  assert.equal(runInfo.head_sha, head)
  assert.equal(runInfo.head_repository.full_name, repo)
  assert.equal(runInfo.conclusion, 'success')
  for (const name of ['docs', 'pack', 'validate (22.x)', 'validate (24.x)', 'validate (Intel Mac)']) {
    assert.ok(
      jobs.some((job) => job.name === name && job.head_sha === head && job.conclusion === 'success'),
      'Required CI job did not pass on the release commit: ' + name,
    )
  }
  assert.match(env.VERSION, versionPattern)
  assert.equal(manifest.name, 'vboxkit')
  assert.equal(manifest.version, env.VERSION)
  assert.equal(manifest.license, 'MIT')
  assert.equal(manifest.repository.url, 'git+https://github.com/' + repo + '.git')
  assert.ok(!manifest.private)
}
async function request(path) {
  const res = await fetch(registry + 'vboxkit/' + path, { signal: AbortSignal.timeout(30000) })
  if (res.status === 404) return null
  assert.ok(res.ok, 'Registry HTTP ' + res.status)
  return res
}
export async function verifyPublic(version, expected, lookup = request) {
  const info = await lookup(version)
  assert.ok(info, 'Package is not public yet')
  const { dist } = await info.json()
  assert.equal(dist.integrity, expected)
  const latest = await lookup('latest')
  assert.equal((await latest?.json())?.version, version)
  const path = '-/vboxkit-' + version + '.tgz'
  assert.equal(dist.tarball, registry + 'vboxkit/' + path)
  const file = await lookup(path)
  assert.ok(file)
  assert.equal(digest(Buffer.from(await file.arrayBuffer())), expected)
}
async function main() {
  if (process.argv[2] === 'plan') return plan(process.env)
  const { VERSION: version, RUN_ID: id, GITHUB_STEP_SUMMARY: summary } = process.env
  assert.match(id, /^[1-9]\d*$/)
  const mode = process.argv[2]
  const dir = process.argv[3]
  const path = join(dir, 'package.tgz')
  const sha = digest(readFileSync(path))
  assert.equal(sha, readFileSync(join(dir, 'integrity.txt'), 'utf8').trim())
  const manifest = JSON.parse(run('tar', ['-xOzf', path, 'package/package.json']))
  const source = 'actions/runs/' + id
  checkCandidate(
    process.env,
    api(source),
    api('git/ref/heads/main').object.sha,
    manifest,
    api(source + '/jobs?per_page=100').jobs,
  )
  const tag = 'vboxkit@' + version
  assert.deepEqual(manifest, JSON.parse(readFileSync('package.json', 'utf8')))
  appendFileSync(summary, [tag, sha, 'Candidate run ' + id, ''].join('\n\n'))
  if (mode === 'inspect') return
  if (mode === 'stage') {
    assert.equal(await request(version), null, 'Version already public')
    execFileSync(
      'npm',
      [
        'stage',
        'publish',
        path,
        '--ignore-scripts',
        '--provenance',
        '--tag=latest',
        '--access=public',
        '--registry=' + registry,
      ],
      { stdio: 'inherit' },
    )
    appendFileSync(
      summary,
      'Review the candidate in npm Staged Packages. Approval requires two-factor authentication.\n',
    )
    return
  }
  assert.equal(mode, 'finalize')
  assert.equal(process.env.GITHUB_EVENT_NAME, 'workflow_dispatch')
  await verifyPublic(version, sha)
  const existing = run('git', ['tag', '--list', tag])
  if (existing) assert.equal(run('git', ['rev-list', '-n', '1', tag]), process.env.GITHUB_SHA)
  else run('git', ['tag', tag, process.env.GITHUB_SHA])
  if (!existing) run('git', ['push', 'origin', 'refs/tags/' + tag])
  const releases = JSON.parse(run('gh', ['release', 'list', '--limit', '100', '--json', 'tagName']))
  if (!releases.some((r) => r.tagName === tag))
    run('gh', ['release', 'create', tag, '--verify-tag', '--title', tag, '--generate-notes'])
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
