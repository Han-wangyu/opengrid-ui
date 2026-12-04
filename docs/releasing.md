# Publishing OpenGrid

Create the GitHub release with its package tarballs and `SHA256SUMS` after the packed host and browser gates pass. npm receives the same tarballs. The publish script checks their hashes, scope and version, then uploads dependencies before their consumers. It verifies the recorded npm integrity and skips versions already published with the same bytes.

For the first release under `@opengrid-ui`, create the npm organization from its owner's account. After the owner signs in with `npm login --auth-type=web` and enables two-factor authentication, download the GitHub release assets and run the command below. Use the tag and directory for the release being published.

```sh
node scripts/publish-npm.mjs v0.1.25 ./npm-assets
node scripts/publish-npm.mjs v0.1.25 ./npm-assets --publish
node scripts/publish-npm.mjs v0.1.25 ./npm-assets --verify
```

The verification command waits for packages accepted by npm to appear in the public registry without attempting another publish.

For later releases, authorize the workflow on each package. With npm 11.15 or newer, run the command below for each published package and complete the owner's two-factor challenge. Run the **npm release** workflow on `main` with the GitHub release tag. The `publish` option is false by default for a dry run. A new trusted publisher must complete its first successful publication within two days. [npm trust command](https://docs.npmjs.com/cli/commands/npm-trust/) · [Trusted publishing](https://docs.npmjs.com/trusted-publishers/)

```sh
npm trust github @opengrid-ui/core --repo Han-wangyu/opengrid-ui --file npm-publish.yml --allow-publish
```

Run the publishing job while the release commit is the tip of `main`, so provenance identifies the exact source used for the release.

After publishing, install the scoped packages into a clean consumer and verify that they resolve from the public npm registry. The versioned GitHub assets remain available for offline or mirrored installation.
