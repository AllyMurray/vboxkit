import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFileSync, appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { join } from 'node:path'
const repo = 'AllyMurray/vboxkit'
const registry = 'https://registry.npmjs.org/'
const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8' }).trim()
const digest = (bytes) => 'sha512-' + createHash('sha512').update(bytes).digest('base64')

export function checkCandidate(env, runInfo, head, manifest) {
  assert.equal(env.GITHUB_EVENT_NAME, 'workflow_dispatch')
  assert.equal(env.GITHUB_REPOSITORY, repo)
  assert.equal(env.GITHUB_REF, 'refs/heads/main')
  assert.equal(env.GITHUB_SHA, head, 'Dispatch must use the current main commit')
  assert.equal(runInfo.path, '.github/workflows/release.yml')
  assert.equal(runInfo.event, 'push')
  assert.equal(runInfo.head_branch, 'main')
  assert.equal(runInfo.head_sha, head)
  assert.equal(runInfo.head_repository.full_name, repo)
  assert.equal(runInfo.conclusion, 'success')
  assert.match(env.VERSION, /^0\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/)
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
  const { VERSION: version, RUN_ID: id, GITHUB_STEP_SUMMARY: summary } = process.env
  assert.match(id, /^[1-9]\d*$/)
  const mode = process.argv[2]
  const dir = process.argv[3]
  const path = join(dir, 'package.tgz')
  const sha = digest(readFileSync(path))
  assert.equal(sha, readFileSync(join(dir, 'integrity.txt'), 'utf8').trim())
  const manifest = JSON.parse(run('tar', ['-xOzf', path, 'package/package.json']))
  const api = (endpoint) => JSON.parse(run('gh', ['api', 'repos/' + repo + '/' + endpoint]))
  checkCandidate(process.env, api('actions/runs/' + id), api('git/ref/heads/main').object.sha, manifest)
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
