# Releasing VBoxKit

A feature PR carries a changeset. Merging the resulting release PR starts automatic staging. **Publication requires approval in npm.** Keep the release commit at the tip of `main` through finalization. A tag, a docs-only change or a plain push without a version increase cannot publish a package.

## Prepare a change

1. Use Node.js 24 and the Bun version in `.bun-version`. Run `bun install --frozen-lockfile` and `(cd docs-site && bun install --frozen-lockfile)`.
2. For a package change, run `bun x --no-install changeset`. Choose a patch or minor release, write a user-facing note and commit the generated file with the change. Leave versioning and the changelog to Changesets. Docs and CI changes alone need no changeset.
3. Run the checks below, then open the feature PR. The local archive includes only the current platform's helper and cannot be used for publication.

~~~sh
bun run check
bun run lint
bun run test:dependency-policy
bun run test:release
bun run test:package
bun run docs:check
bun run docs:build
bun audit
(cd docs-site && bun audit)
~~~

## Merge the release PR

The [release workflow](https://github.com/AllyMurray/vboxkit/actions/workflows/release.yml) audits both projects on `main`. Pending changesets open or update a release PR on `changeset-release/main`. Review the version, changelog and changeset removals. If GitHub requests approval to run the bot-created PR checks, [approve those workflows](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow). Merge after CI passes.

When the version increases and the pending changesets have been consumed, release waits for the [CI push run](https://github.com/AllyMurray/vboxkit/actions/workflows/ci.yml) on the merged commit. CI builds a universal macOS executable and two static Linux executables. It checks the package inventory and tests the same archive with npm and Bun on both architectures of both operating systems. The docs job builds the production site. A failed or skipped required job blocks staging.

CI saves `package.tgz` and `integrity.txt` in the `vboxkit-candidate` artifact for 90 days. Record the **CI push run ID**, package version and SHA-512 integrity from the summaries. Release downloads and inspects that archive, verifies its origin, manifest and checksum, then stages the same bytes with provenance. Only the stage job requests npm credentials via OIDC.

## Approve and finalize

1. Review the package, version, contents and integrity in npm Staged Packages. Approve with two-factor authentication when ready. Reject an incorrect candidate before attempting a replacement.
2. Run the release workflow manually on `main` with **finalize**, the original CI push run ID and exact version. The workflow verifies the public registry integrity, latest tag and downloaded bytes against that archive before creating the `vboxkit@<version>` tag and GitHub release. It also refreshes Pages.

## Recovery

- **inspect** checks a successful CI push archive without npm credentials. Select the original numeric CI run ID and version on `main`. PR runs, manual CI runs and release workflow IDs are ineligible.
- **stage** retries a failed or timed-out staging operation using that same tested archive. Check npm first to avoid submitting a version twice. A public version cannot be reused.
- **finalize** can be retried after npm finishes processing. If the tag and release already exist, the workflow checks the tag and skips duplicate creation.
- If `main` moved or the artifact expired, investigate the original run and npm state before proceeding. Do not substitute a local rebuild for a staged or approved archive.

## Repository settings

- In GitHub Actions, allow Actions to create and approve pull requests. The workflow uses that permission to maintain a release PR. Review and merge stay with maintainers.
- Use [GitHub Actions as the Pages source](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site). Changes under `docs-site/` or to `deploy-docs.yml` trigger deployment from the main commit after the release checks. For a manual rebuild, run [Deploy Docs](https://github.com/AllyMurray/vboxkit/actions/workflows/deploy-docs.yml) on `main`.
- Configure the [npm trusted publisher](https://docs.npmjs.com/trusted-publishers/) for owner **AllyMurray**, repository **vboxkit**, workflow **release.yml** and no environment. Leave **Allow npm publish** and **Allow npm dist-tag** unchecked. No npm token belongs in GitHub secrets.
