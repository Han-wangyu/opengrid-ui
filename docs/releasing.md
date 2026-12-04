# Publishing OpenGrid

Create the GitHub release with its package tarballs and `SHA256SUMS` after the packed host and browser gates pass. npm receives the same tarballs. The publish script checks their hashes, scope and version, then uploads dependencies before their consumers. It verifies the recorded npm integrity and skips versions already published with the same bytes.

For the first release under `@opengrid-ui`, create the npm organization from its owner's account. After the owner signs in with `npm login --auth-type=web` and enables two-factor authentication, download the GitHub release assets and run the command below. Use the tag and directory for the release being published.

```sh
node scripts/publish-npm.mjs v0.1.25 ./npm-assets
node scripts/publish-npm.mjs v0.1.25 ./npm-assets --publish
```

For later releases, add a GitHub Actions trusted publisher to each package in its npm settings. Use `Han-wangyu` as the owner, `opengrid-ui` as the repository, and `npm-publish.yml` as the workflow filename. Enable the `npm publish` action. Run the **npm release** workflow on `main` with the GitHub release tag. The `publish` option is false by default for a dry run. [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/)

After publishing, install the scoped packages into a clean consumer and verify that they resolve from the public npm registry. The versioned GitHub assets remain available for offline or mirrored installation.
