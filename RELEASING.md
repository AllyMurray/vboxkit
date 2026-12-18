# Releasing VBoxKit

Build once on GitHub and use the same archive for testing, staging and verification. No push or tag directly publishes a package. Keep the selected commit at the tip of main until finalization.

## Prepare the candidate

1. Use an unreleased 0.x.y version in package.json and add its entry to CHANGELOG.md. Run the checks below.
2. Push the reviewed commit to main. Open the [Release workflow](https://github.com/AllyMurray/vboxkit/actions/workflows/release.yml) and wait for the push run to pass. Record its numeric run ID and the SHA-512 integrity in the job summary.
3. Run the workflow on main with the **inspect** operation, the successful push run ID and the exact package version. This verifies the source, commit, repository, archive metadata and hash without npm credentials.

The push build compiles a universal macOS executable and two static Linux executables, checks the package inventory and tests the same archive with npm and Bun on both architectures of both operating systems. The archive and its checksum are stored as the vboxkit-candidate artifact for 30 days. Local package tests contain only the current platform's helper and must never be used for publication.

~~~sh
bun install --frozen-lockfile
bun run check
bun audit
bun run test:package
node --test scripts/release.test.mjs
~~~

## First package

If npm does not yet offer package settings for this name, the maintainer can [create a package by staging it](https://docs.npmjs.com/cli/v11/commands/npm-stage/) from an authenticated npm CLI with staged publishing support. Use the inspected GitHub archive. Verify it against the job summary before uploading. Do not upload the same version again from Actions.

~~~sh
gh run download "$RUN_ID" --repo AllyMurray/vboxkit --name vboxkit-candidate --dir candidate
test "sha512-$(openssl dgst -sha512 -binary candidate/package.tgz | openssl base64 -A)" = "$(cat candidate/integrity.txt)"
# Cache the CI version of npm without changing the global installation.
npm exec --yes --ignore-scripts --package=npm@11.21.3 -- npm stage --help
npm exec --yes --offline --ignore-scripts --package=npm@11.21.3 -- npm stage publish ./candidate/package.tgz --offline --dry-run --json --ignore-scripts --access=public --tag=latest --registry=https://registry.npmjs.org/
~~~

Check that the offline rehearsal reports the same integrity value. When ready to send the inspected version for approval, sign in to npm and stage it once.

~~~sh
npm exec --yes --ignore-scripts --package=npm@11.21.3 -- npm stage publish ./candidate/package.tgz --ignore-scripts --access=public --tag=latest --registry=https://registry.npmjs.org/
~~~

## Trusted publisher and approval

In npm package settings choose GitHub Actions. Use owner **AllyMurray**, repository **vboxkit**, workflow **release.yml** and no environment. Leave **Allow npm publish** and **Allow npm dist-tag** unchecked. No npm token belongs in GitHub secrets. Set up the connection when ready to use it. [npm requires the first successful trusted publish within two days](https://docs.npmjs.com/trusted-publishers/).

- For a connected package, run **stage** on main with the original successful push run ID and version. Only this job requests an OIDC token. It uses npm staged publishing with provenance. The archive remains private pending approval.
- Check the package, version, contents and integrity in npm Staged Packages. Approve with two-factor authentication when ready. If the staged version is wrong, reject it before staging a replacement. A public version cannot be reused.
- After approval, run **finalize** on main with the same push run ID and version. It checks the public version, latest tag, registry integrity and downloaded bytes before creating the matching Git tag and GitHub release. Retry only finalization if npm has not finished processing.

If a branch moves or an artifact expires before approval, investigate the original run and the current npm state before proceeding. Never substitute a local rebuild for an already approved artifact.
