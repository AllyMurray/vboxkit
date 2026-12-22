import assert from 'node:assert/strict'

// Read the lock without installing dependencies or executing package hooks.
// Bun keys nested versions by install path, e.g. "parent/@scope/child".
export function lockGraph(text) {
  const lock = Bun.JSON5.parse(text)
  const project = lock.workspaces['']
  const nodes = new Map()
  for (const [key, [identity, , metadata]] of Object.entries(lock.packages)) {
    const split = identity.lastIndexOf('@')
    assert(split > 0, 'Invalid locked package ' + key)
    nodes.set(key, { name: identity.slice(0, split), version: identity.slice(split + 1), metadata })
  }

  function dependencies(metadata, parent = '') {
    return Object.keys({ ...metadata.dependencies, ...metadata.optionalDependencies }).map((name) => {
      let path = parent
      while (path) {
        if (nodes.has(path + '/' + name)) return path + '/' + name
        path = path.replace(/(?:^|\/)(?:@[^/]+\/)?[^/]+$/, '')
      }
      assert(nodes.has(name), 'Missing locked dependency ' + name)
      return name
    })
  }
  for (const [key, node] of nodes) node.edges = dependencies(node.metadata, key)
  const runtime = new Set(dependencies(project))
  for (const key of runtime) {
    for (const child of nodes.get(key).edges) runtime.add(child)
  }
  const direct = dependencies(project).concat(dependencies({ dependencies: project.devDependencies }))
  return { nodes, direct, runtime }
}
