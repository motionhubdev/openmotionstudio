# Publishing oms

> **Status:** Current · **Updated:** 2026-12-17

How a version of `@motionhub/oms` reaches npm, and what a maintainer does for it.

A tag `oms-v<version>` on main runs `.github/workflows/publish-oms.yml`: it packs the tarball, drives it installed on
Linux, macOS and Windows, and publishes it on npm with `npm publish`. The decisions are
[ADR 0020](../adr/0020-oms-is-published-on-npm-from-a-tag.md) and
[ADR 0045](../adr/0045-oms-is-published-without-a-staged-approval.md).

## Which version

oms and the Studio share their minor version ([ADR 0064](../adr/0064-the-studio-and-oms-share-a-minor-version.md)):

- **A patch** (0.4.0 → 0.4.1) is oms's alone, for a change that leaves the film's format, the engine and the files the
  Studio reads as they were: its skill, a command's output, a fix.
- **A minor version** (0.4 → 0.5) is both's, for a change to anything they share. Set the same version in
  `apps/cli/package.json` and `apps/desktop/package.json` in one pull request, and push both tags, `oms-v<version>`
  and `v<version>`, on its merged commit; the Studio's tag builds its signed installers for GitHub Releases
  (`build.yml`, [code signing](code-signing.md)).

## A version

1. In a pull request, set `version` in `apps/cli/package.json` and add the change to `CHANGELOG.md`. Merge it.
2. Tag the merged commit and push the tag:

   ```bash
   git fetch origin main
   git tag oms-v<version> origin/main
   git push origin oms-v<version>
   ```

3. Wait for **Publish oms**: `pack`, then `verify` on three platforms, then `publish`. When `publish` passes, the
   version is on npm. A version with a prerelease part (`0.2.0-beta.1`) goes to the dist-tag `next`, any other to
   `latest`.

A tag that names another version than `package.json`, or a commit main does not hold, stops at `pack`. A failed
`verify` publishes nothing: fix it on main, then move the tag to the fixed commit, since that version never reached npm:

```bash
git push origin :refs/tags/oms-v<version>
git fetch origin main
git tag -f oms-v<version> origin/main
git push origin oms-v<version>
```

A version npm has published never changes: a fix after it is a new version.

## Once, before the first version

npm sets a trusted publisher only on a package that exists, so the first version is published by hand. This was done
for 0.1.0; it is here for a package set up again.

1. Create the GitHub environment `npm-release` in the repository's settings (Environments), with the maintainers as
   required reviewers if you want a second look before a version is published: nothing else stands between a tag and
   npm.
2. Push the tag `oms-v0.1.0`. `pack` and `verify` pass; `publish` fails, since npm has no trusted publisher for the
   package yet.
3. Download the run's `oms-tarball` artifact and publish that tarball, signed in to npm as a maintainer of the
   `@motionhub` scope:

   ```bash
   npm publish motionhub-oms-0.1.0.tgz --access public
   ```

4. On npmjs.com, in `@motionhub/oms`'s settings, add a trusted publisher:
   - GitHub Actions;
   - organisation `motionhubdev`, repository `openmotionstudio`;
   - workflow `publish-oms.yml`, environment `npm-release`, allowed to run `npm publish`.

   It must publish within two days of being saved, or it expires: the next version's tag is that publish, so add it
   when that version is ready.

From then on, every version is the steps above.
