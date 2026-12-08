# 36. History keeps contents as blobs named by their digest

> **Status:** Accepted, amends [0007](0007-local-checkpoints-track-agent-source-writes.md) · **Date:** 2026-12-07

How History stores the bytes of the files a turn changed, so that a turn of any size keeps its checkpoint.

## Context

[ADR 0007](0007-local-checkpoints-track-agent-source-writes.md) kept every checkpoint in one `history.json`, each file's
bytes before and after in base64, rewritten whole with one `JSON.stringify` on every save. A note caps each file at
2 MiB but nothing caps their sum, so a production session in which an outside agent wrote many binary files (renders
from Blender) passed V8's longest string and the save failed with `Invalid string length`: the turn's checkpoint was
lost, and every later save of that project would have failed the same way.

## Decision

- **Contents are blobs.** `.oms/history/blobs/<sha256>` holds a file's exact bytes (not base64), named by the hex
  SHA-256 of those bytes. The same bytes are kept once, however many files, turns or restorations name them.
- **Entries name blobs.** `.oms/history/entries.json` is the list of entries: each one's id, request label, time,
  whether it is a restoration, and its changes as project-relative paths with the digest of the bytes before and
  after (null for absent). Its size grows with the number of changes, not with their bytes.
- **Order and read-back.** A blob is written to a temporary file in `blobs/`, flushed and renamed into place, then read
  back and checked against its name; only then is an entry naming it saved. The list is written to a temporary file,
  flushed, read back and compared, and renamed over `entries.json`: an entry is visible only once it reads back whole.
  A built-in agent's write changes the source file only after the entry recording it is saved.
- **Restore checks every byte before touching a file.** Every affected path must hold the bytes its last entry
  recorded, and History's copy of both sides of every change must exist and match its digest; otherwise nothing is
  changed. Symbolic links (at `.oms/`, `history/`, `blobs/`, a blob or a project path) are refused. A restoration
  records an inverse entry, which names blobs already kept. The rest of ADR 0007 stands: discontinuous History is
  refused, unrelated files are never touched, History is never pruned.
- **A file over 2 MiB stays out of History.** A note, which an outside agent's turn is recorded from, skips it as
  media rather than source: its change is not recorded, and no restoration touches it. A built-in agent's
  `write_file` and `edit_file` write text, which is recorded whatever its size. The bound also keeps the note, held in
  memory for the length of a turn, finite.
- **No migration.** An earlier build's `.oms/history.json` is not read, moved or deleted.

## Reason

- One string, and one file rewritten whole, for all of a project's recovery bytes has no limit that holds; a list of
  digests stays small while the bytes go to the disk once each, in files of their own.
- Content addressing makes dedup and the integrity check the same thing: a blob is right exactly when its bytes hash
  to its name, so a damaged or partly written blob is found before a restoration relies on it, and is rewritten the
  next time those bytes are kept.
- Writing blobs first means a crash at any point leaves either the previous list or the new one, each naming only
  blobs that exist.

## Cost

- A crash between the blobs and the entry, or a failed save, leaves blobs that no entry names (and possibly a
  `.tmp` file). They are harmless and are not collected: collecting would need to know that no other window is midway
  through a save, and History is never silently pruned. Deleting `.oms/history/` by hand drops History whole.
- History still grows without bound, now in blobs on the disk rather than in one file; a bound, when one is needed, is
  a choice the person makes in the Studio, proposed in a new ADR, never a silent prune.
- A change to a file over 2 MiB made by an outside agent cannot be undone from History.
- A project's History from a build before this one starts afresh (see the changelog).
