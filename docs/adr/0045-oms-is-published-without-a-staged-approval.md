# 45. oms is published without a staged approval

> **Status:** Accepted · **Date:** 2026-12-10

How a tagged version of `@motionhub/oms` reaches npm once CI has tested it.

## Decision

Everything in [ADR 0020](0020-oms-is-published-on-npm-from-a-tag.md) holds but its approval step:

- **The tag publishes.** `.github/workflows/publish-oms.yml` publishes the tarball it packed and drove on three platforms
  with `npm publish`, by trusted publishing (GitHub's OIDC, in the `npm-release` environment, no token), its scripts
  not run. npm attaches provenance to it. There is no `npm stage approve`: when the job passes, the version is public.
- **A prerelease is not `latest`.** A version with a prerelease part goes to the dist-tag `next`, any other to `latest`.
- **The last human gate is the tag and the environment.** Only a maintainer pushes an `oms-v*` tag on main's history,
  and the `npm-release` environment may require a maintainer's review before the job runs.
- The trusted publisher on npmjs.com allows `npm publish` for `publish-oms.yml` and `npm-release`.

The motionhub packages (`@motionhub/cli`, `@motionhub/runtime` and its bindings) are published the same way from
`motionhubdev/motionhub`.

## Reason

Every version waited for a maintainer to find its stage id and approve it with a second factor, after a tag and a
three-platform test had already said it was ready. That step added no check the workflow does not make, and a release
was not out until someone remembered it.

## Cost

- A tag pushed by mistake on main's history publishes, and a published version never changes: the fix is a new
  version, and `npm deprecate` for the wrong one.
- The second factor no longer guards a release; the tag's protection and the environment's reviewers do.
