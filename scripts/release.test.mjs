import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { checkCandidate, verifyPublic } from './release.mjs'

test('accept only a successful trusted main push for the selected version and commit', () => {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
  const repo = 'AllyMurray/vboxkit'
  const env = {
    GITHUB_EVENT_NAME: 'workflow_dispatch',
    GITHUB_REPOSITORY: repo,
    GITHUB_REF: 'refs/heads/main',
    GITHUB_SHA: 'tip',
    VERSION: pkg.version,
  }
  const run = {
    path: '.github/workflows/release.yml',
    event: 'push',
    head_branch: 'main',
    head_sha: 'tip',
    head_repository: { full_name: repo },
    conclusion: 'success',
  }
  checkCandidate(env, run, 'tip', pkg)
  for (const change of [
    { path: 'other.yml' },
    { event: 'pull_request' },
    { head_branch: 'other' },
    { head_sha: 'old' },
    { head_repository: { full_name: 'another/repo' } },
    { conclusion: 'failure' },
  ]) {
    assert.throws(() => checkCandidate(env, { ...run, ...change }, 'tip', pkg))
  }
  assert.throws(() => checkCandidate(env, run, 'later', pkg))
  assert.throws(() => checkCandidate({ ...env, VERSION: '0.0.0' }, run, 'tip', pkg))
  assert.throws(() => checkCandidate(env, run, 'tip', { ...pkg, private: true }))
})
test('finalization requires matching npm integrity, latest and downloaded bytes', async () => {
  const integrity = 'sha512-' + createHash('sha512').update('archive').digest('base64')
  const lookup = async (key) =>
    key === '0.1.0'
      ? Response.json({
          dist: { integrity, tarball: 'https://registry.npmjs.org/vboxkit/-/vboxkit-0.1.0.tgz' },
        })
      : key === 'latest'
        ? Response.json({ version: '0.1.0' })
        : new Response('archive')
  await verifyPublic('0.1.0', integrity, lookup)
  for (const path of ['0.1.0', 'latest', '-/vboxkit-0.1.0.tgz']) {
    await assert.rejects(
      verifyPublic('0.1.0', integrity, (key) => (key === path ? Response.json({}) : lookup(key))),
    )
  }
})
