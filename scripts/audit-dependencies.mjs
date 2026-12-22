import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, appendFileSync } from 'node:fs'
import { lockGraph } from './lockfile.mjs'

const levels = ['info', 'low', 'moderate', 'high', 'critical']

// Query both inventories together so base and head see the same advisories.
export function findings(graph, reports) {
  const result = new Map()
  for (const [key, { name, version }] of graph.nodes) {
    for (const report of reports[name] ?? []) {
      const id = report.url.match(/GHSA-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}/)?.[0]
      assert(
        id && levels.includes(report.severity) && typeof report.vulnerable_versions === 'string',
        'Invalid registry advisory for ' + name,
      )
      if (!Bun.semver.satisfies(version, report.vulnerable_versions)) continue
      const issue = id + ' ' + name + '@' + version
      result.set(issue, {
        severity: report.severity,
        runtime: graph.runtime.has(key) || result.get(issue)?.runtime === true,
      })
    }
  }
  return result
}

export function regressions(base, head) {
  return [...head].filter(([key, finding]) => {
    const previous = base.get(key)
    return (
      !previous ||
      (finding.runtime && !previous.runtime) ||
      levels.indexOf(finding.severity) > levels.indexOf(previous.severity)
    )
  })
}

async function audit(project, sha) {
  assert(['.', 'docs-site'].includes(project))
  assert.match(sha, /^[a-f0-9]{40}$/)
  const root = new URL('../', import.meta.url)
  const file = project === '.' ? 'bun.lock' : 'docs-site/bun.lock'
  const git = (...args) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 ** 2 })
  // The first PR adding docs has no baseline for that project.
  const base =
    project === 'docs-site' && !git('ls-tree', sha, '--', file)
      ? { nodes: new Map() }
      : lockGraph(git('show', sha + ':' + file))
  const head = lockGraph(readFileSync(new URL(file, root), 'utf8'))
  const inventory = Object.create(null)
  for (const graph of [base, head]) {
    for (const { name, version } of graph.nodes.values()) {
      const versions = (inventory[name] ??= [])
      if (!versions.includes(version)) versions.push(version)
    }
  }
  const res = await fetch('https://registry.npmjs.org/-/npm/v1/security/advisories/bulk', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(inventory),
    signal: AbortSignal.timeout(60_000),
  })
  assert(res.ok, 'Audit registry HTTP ' + res.status)
  const reports = await res.json()
  assert(reports && typeof reports === 'object' && !Array.isArray(reports))
  for (const [name, items] of Object.entries(reports)) assert(inventory[name] && Array.isArray(items))
  const current = findings(head, reports)
  const issues = regressions(findings(base, reports), current)
  const summary = [
    '### Dependency audit for ' + (project === '.' ? 'VBoxKit' : project),
    current.size + ' findings, ' + issues.length + ' regressions against ' + sha,
    ...issues.map(
      ([key, f]) => '- ' + key + ' (' + f.severity + ', ' + (f.runtime ? 'runtime' : 'dev') + ')',
    ),
    '',
  ].join('\n')
  console.log(summary)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary)
  if (issues.length) process.exitCode = 1
}

if (import.meta.main) await audit(...process.argv.slice(2))
