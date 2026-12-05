# Publishing OpenGrid

## Prepare the release

Add a Changeset for each user-facing change with `pnpm exec changeset add`. Run `pnpm exec changeset status` to review the plan. The public packages form a fixed release group and share the highest version bump in the plan. [Changesets fixed packages](https://changesets.dev/guide/fixed-packages)

Run `pnpm release:version` on the release branch to apply the plan, write changelogs and regenerate the tagged installation links in `README.md` and `llms.txt`. Review the diff and commit it. CI and `pnpm release:pack` check that the public package versions and both guides agree.

After the packed host and browser gates pass, tag the tested commit and create a GitHub release with the tarballs and `SHA256SUMS` from `pnpm release:pack`. npm receives the same tarballs. The publish script checks their hashes, scope and version, then uploads dependencies before their consumers. It verifies the recorded npm integrity and skips versions already published with the same bytes.

## Publish to npm

Use the package version under release for each example.

```sh
tag="v$(node -p 'require("./packages/core/package.json").version')"
```

For the first release under `@opengrid-ui`, create the npm organization from its owner's account. After the owner signs in with `npm login --auth-type=web` and enables two-factor authentication, download the GitHub release assets and run the command below. Use the tag and directory for the release being published.

```sh
node scripts/publish-npm.mjs "$tag" ./npm-assets
node scripts/publish-npm.mjs "$tag" ./npm-assets --publish
node scripts/publish-npm.mjs "$tag" ./npm-assets --verify
```

The verification command waits for public npm downloads and compares them with the GitHub release assets. It can resume verification after npm accepts the uploads.

For later releases, authorize the workflow on each package. With npm 11.15 or newer, run the command below for each published package and complete the owner's two-factor challenge. A new trusted publisher must complete its first successful publication within two days. [npm trust command](https://docs.npmjs.com/cli/commands/npm-trust/) · [Trusted publishing](https://docs.npmjs.com/trusted-publishers/)

```sh
npm trust github @opengrid-ui/core --repo Han-wangyu/opengrid-ui --file npm-publish.yml --allow-publish
```

Run the **npm release** workflow from the release tag so provenance identifies the exact source used for the release. The first command checks the assets. The second publishes them once all packages have a trusted publisher. [GitHub workflow dispatch](https://docs.github.com/en/rest/actions/workflows#create-a-workflow-dispatch-event)

```sh
gh workflow run npm-publish.yml --ref "$tag" -f tag="$tag"
gh workflow run npm-publish.yml --ref "$tag" -f tag="$tag" -f publish=true
```

If npm is still processing accepted uploads when the workflow stops, run the verification alone from `main`.

```sh
gh workflow run npm-publish.yml --ref main -f tag="$tag" -f verify_only=true
```

After verification, install the scoped packages into a clean consumer. The versioned GitHub assets remain available for offline or mirrored installation.
