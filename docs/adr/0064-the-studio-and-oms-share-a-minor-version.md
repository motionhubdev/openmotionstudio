# 64. The Studio and oms share a minor version

> **Status:** Accepted · **Date:** 2026-12-17

Which versions of the Studio and of `oms` go together, and how each is released.

## Decision

- **A minor version names one engine.** The Studio and `@motionhub/oms` carry the same major and minor version:
  Studio 0.4.x and oms 0.4.x draw, check and export a film with the same runtime, preview core and film format, read
  the same `.oms/` state and the same playbook and film files.
- **A change either one would read differently raises both.** A change to the film's format, the engine, a file format
  they share (`.oms`, `.omp`, a project's `.oms/`) or what one writes that the other reads goes out in a new minor
  version of both, released together from the same commit of main.
- **A patch is each one's own.** A fix or an addition that leaves what they share as it was is a patch of the one it
  changes: oms 0.4.1 with no Studio 0.4.1, or the other way round. A patch never changes what they share.
- **Each keeps its tag and its release.** `v<version>` builds the Studio's installers (`build.yml`, GitHub Releases)
  and `oms-v<version>` publishes oms on npm (`publish-oms.yml`, [publishing oms](../ops/publishing-oms.md)); a minor
  version of both is the two tags on the same commit.

## Context

Until 0.3 each was versioned alone: the Studio was at 0.3.0 while oms had gone on to 0.3.2, and nothing said which oms
made films the Studio could open, though each version of oms carries the Studio's player, runtime and film format as
they were at its commit ([ADR 0020](0020-oms-is-published-on-npm-from-a-tag.md)). A film or a project goes from one to
the other (an agent in a terminal and a person in the Studio on the same folder), so which versions agree is a question
people have. oms is released more often than the Studio, mostly for its skill and its commands.

## Consequences

- Matching minor versions is the one rule a person needs: oms 0.4.x and Studio 0.4.x work on the same project.
- A minor version costs both releases, the Studio's signed installers included, even where one changed less.
- oms keeps its patches without rebuilding the Studio's installers, and the Studio its fixes without a version of oms
  that holds nothing new.
- One tag for both was weighed: simpler to cut, but every oms fix would ship installers that change nothing and prompt
  every Studio to update.
