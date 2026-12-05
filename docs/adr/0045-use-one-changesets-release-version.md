# Use one Changesets release version

The public release, checksum file, npm tag and agent guide refer to one version for all nine packages. The repository had Changesets installed, but applying a change to one package left the rest of the release on the prior version and left the installation links pointing to old tarballs.

Use a single Changesets fixed group for the public workspace packages. Contributors record the package change and its version bump in a Changeset. `pnpm release:version` applies the release plan, writes changelogs and regenerates installation links from the public manifests. Check the fixed group, versions and generated docs in CI and before packaging. [Changesets fixed packages](https://changesets.dev/guide/fixed-packages)

Keep the existing packed-tarball publishing route. GitHub Actions accepts npm writes from the matching release tag so the provenance points at that tag. The workflow can still verify existing artifacts from `main`.
