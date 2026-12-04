# Publishing OpenGrid

Create the GitHub release with its package tarballs and `SHA256SUMS` after the packed host and browser gates pass. npm receives the same tarballs. The publish script checks their hashes, scope and version, then uploads dependencies before their consumers. It verifies the recorded npm integrity and skips versions already published with the same bytes.

For the first release under `@opengrid-ui`, create the npm organization from its owner's account. After the owner signs in with `npm login --auth-type=web` and enables two-factor authentication, download the GitHub release assets and run the command below. Use the tag and directory for the release being published.

```sh
node scripts/publish-npm.mjs v0.1.25 ./npm-assets
node scripts/publish-npm.mjs v0.1.25 ./npm-assets --publish
node scripts/publish-npm.mjs v0.1.25 ./npm-assets --verify
```

The verification command waits for public npm downloads and compares them with the GitHub release assets. It can resume verification after npm accepts the uploads.

For later releases, authorize the workflow on each package. With npm 11.15 or newer, run the command below for each published package and complete the owner's two-factor challenge. A new trusted publisher must complete its first successful publication within two days. [npm trust command](https://docs.npmjs.com/cli/commands/npm-trust/) · [Trusted publishing](https://docs.npmjs.com/trusted-publishers/)

```sh
npm trust github @opengrid-ui/core --repo Han-wangyu/opengrid-ui --file npm-publish.yml --allow-publish
```

Run the **npm release** workflow from the release tag so provenance identifies the exact source used for the release. The first command checks the assets. The second publishes them once all packages have a trusted publisher. [GitHub workflow dispatch](https://docs.github.com/en/rest/actions/workflows#create-a-workflow-dispatch-event)

```sh
gh workflow run npm-publish.yml --ref v0.1.27 -f tag=v0.1.27
gh workflow run npm-publish.yml --ref v0.1.27 -f tag=v0.1.27 -f publish=true
```

If npm is still processing accepted uploads when the workflow stops, run the verification alone from `main`.

```sh
gh workflow run npm-publish.yml --ref main -f tag=v0.1.37 -f verify_only=true
```

After verification, install the scoped packages into a clean consumer. The versioned GitHub assets remain available for offline or mirrored installation.
