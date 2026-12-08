# 43. A final verification is kept against the film's content revision

> **Status:** Accepted · **Date:** 2026-12-08

Where the result of an agent's final verification of a film lives, what it is measured against, and when it stops
counting.

## Context

`check` is the agent's fast look at the film: it builds it and draws a few frames. The plan
([Blender and live 3D](../tech/blender-and-live-3d.md), "Final verification is a separate gate") asks for a stronger
gate an agent runs after its last edit, whose result outlives the session: a person reopening the project should see
whether the film as it is now passed. A build's `version` cannot identify that film. It counts the bundler's builds
while the project is open and starts again from 1 at the next open, so a stale result could be read as a pass.

## Decision

- **The content revision** is a SHA-256 over:
  - the Studio's version, which carries the runtime and the preview core;
  - every project file the bundler read for the build (esbuild's metafile inputs inside the project: the sources and
    the binary assets they import), each path with the digest of its bytes, a missing file counted as gone;
  - the files the film reaches by path while it plays (its `<Sound>` files and its narration's clips);
  - the motions' faces the build declared (`.oms/build/fonts.css`).

  The Studio's own copy of three.js is covered by its version, not hashed.
- **`.oms/verified.json`** keeps the last verification:
  - `revision`: the content revision taken before anything was drawn;
  - `at`;
  - `passed`;
  - `exported`: whether an MP4 was encoded;
  - `live3d`: three.js or a `.glb` among the imports;
  - `files`: the paths reached at play time, hashed again on every later comparison;
  - `checks`: each `{ name, ok, text }`, where `ok: null` means not checked.

  It is written whole and then renamed into place. A file that does not read as one counts as no verification.
- **A verification stands or goes stale by revision alone.**
  - It is *verified* while the revision computed now equals `revision` and it passed.
  - It is *stale* once the revision differs, or once the run itself saw the film change. The imports are hashed again
    after the review and the whole revision again at the end, and either change adds an `unchanged during verification`
    check that keeps the result stale for good.
  - Otherwise it is *unverified*.

  The main process measures it after every successful build and sends it with the build (`BuildResult.verification`).
  The review panel says it in one line.
- **A live 3D film is verified only with an export.** Its first second is encoded to an MP4 under `.oms/verify/`,
  removed afterwards. If that fails, the film is not export-verified and does not pass.

## Reason

- A digest of what the film is made of names the same film across reopenings, processes and machines with the same
  Studio version. Hashing only what the bundler read keeps unrelated files (`blender/`, renders, notes) from making a
  verification stale.
- A record that only the revision can make current cannot be revived by a reopen, which numbers builds from 1 again,
  or by an edit made during the run.

## Cost

- A film that loads a project file by path in any other way, `fetch('media/data.json')` for example, can change
  without making the result stale. Sounds and narration are the reaches the Studio knows of.
- Every build hashes the imports when a record exists. A file is hashed again only when its size or modification time
  changes, but a large model still costs one read whenever it is replaced.
- A new Studio version makes every verification stale, even one whose film would draw the same.
- Undoing this means dropping or migrating `.oms/verified.json`. Under the stage rule, an older file is left in place
  and not read.
