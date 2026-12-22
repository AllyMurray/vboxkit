import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { checkCandidate, verifyPublic, waitForCi, pushOperation } from './release.mjs'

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
    path: '.github/workflows/ci.yml',
    event: 'push',
    head_branch: 'main',
    head_sha: 'tip',
    head_repository: { full_name: repo },
    conclusion: 'success',
  }
  const jobs = ['docs', 'pack', 'validate (22.x)', 'validate (24.x)', 'validate (Intel Mac)'].map((name) => ({
    name,
    head_sha: 'tip',
    conclusion: 'success',
  }))
  checkCandidate(env, run, 'tip', pkg, jobs)
  for (const change of [{ conclusion: 'skipped' }, { head_sha: 'other' }, { name: 'other' }]) {
    assert.throws(() => checkCandidate(env, run, 'tip', pkg, [{ ...jobs[0], ...change }, ...jobs.slice(1)]))
  }
  checkCandidate({ ...env, GITHUB_EVENT_NAME: 'push' }, run, 'tip', pkg, jobs)
  assert.throws(() => checkCandidate({ ...env, GITHUB_EVENT_NAME: 'pull_request' }, run, 'tip', pkg, jobs))
  for (const change of [
    { path: 'other.yml' },
    { event: 'pull_request' },
    { head_branch: 'other' },
    { head_sha: 'old' },
    { head_repository: { full_name: 'another/repo' } },
    { conclusion: 'failure' },
  ]) {
    assert.throws(() => checkCandidate(env, { ...run, ...change }, 'tip', pkg, jobs))
  }
  assert.throws(() => checkCandidate(env, run, 'later', pkg, jobs))
  assert.throws(() => checkCandidate({ ...env, VERSION: '0.0.0' }, run, 'tip', pkg, jobs))
  assert.throws(() => checkCandidate(env, run, 'tip', { ...pkg, private: true }, jobs))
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

test('only a version increase consuming the changesets selects automatic staging', () => {
  assert.equal(pushOperation('0.1.0', '0.1.0', false, false), 'skip')
  assert.equal(pushOperation('0.1.0', '0.1.0', true, false), 'prepare')
  assert.equal(pushOperation('0.1.9', '0.1.10', false, true), 'stage')
  assert.equal(pushOperation('0.1.9', '0.2.0', false, true), 'stage')
  assert.throws(() => pushOperation('0.1.0', '0.1.1', true, true))
  assert.throws(() => pushOperation('0.1.0', '0.1.1', false, false))
  assert.throws(() => pushOperation('0.1.0', '0.0.9', false, true))
  assert.throws(() => pushOperation('0.1.0', '1.0.0', false, true))
})

test('wait for successful push CI on the exact commit', async () => {
  const sha = 'c'.repeat(40)
  const run = {
    head_sha: sha,
    head_branch: 'main',
    event: 'push',
    status: 'completed',
    id: 123,
    conclusion: 'success',
  }
  let attempts = 0
  const lookup = () => ({
    workflow_runs: [
      { ...run, head_sha: 'old', id: 1 },
      { ...run, event: 'pull_request', id: 2 },
      { ...run, status: ++attempts === 1 ? 'in_progress' : 'completed' },
    ],
  })
  assert.equal(await waitForCi(sha, lookup, async () => {}), '123')
  assert.equal(attempts, 2)
  await assert.rejects(waitForCi(sha, () => ({ workflow_runs: [{ ...run, conclusion: 'failure' }] })))
})
