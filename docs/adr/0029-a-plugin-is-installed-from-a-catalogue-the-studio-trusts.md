# 29. A plugin is installed from a catalogue the Studio trusts

> **Status:** Accepted · **Date:** 2026-12-01

How a plugin comes to be in the Studio and leaves it: installed into userData from a catalogue whose digests the
Studio trusts, checked against them every time it is read, and removed again, with the Studio's own plugins as the
catalogue's first entries.

## Context

[ADR 0028](0028-the-studios-providers-and-skills-are-plugins-of-its-own.md) loaded plugins only from the Studio's
resources: no install. The developer wants Settings to install and uninstall plugins by the mechanism a downloaded
plugin will use later, not by a switch. Two things make that more than a copy:

- userData can be written by any program of the person's. A plugin's code loaded from there could be replaced by
  something that was never the Studio's, and run with the plugin's hosts and keys.
- A plugin a film or a provider depends on can be removed: a voice a film speaks in, the skill every agent is given.

## Decision

- **A catalogue lists what can be installed**: each plugin's kind, id, version, and the digest of its files (SHA-256
  over each file's path and SHA-256, in order). Today it is `resources/plugins/catalogue.json`, written by the build
  beside the Studio's own plugins and signed with the app; later a remote catalogue, which will need its own signature.
  It also says which plugins are **required** (the film skill) and which are **installed by default** (the plugins
  v0.1 had built in).
- **Installing copies a plugin's files into `userData/plugins/<kind>/<id>/`**: into a fresh folder beside it, checked
  against the catalogue's digest, then renamed into place, so a half-copied plugin is never read. Uninstalling removes
  that folder. The folders are the truth of what is installed.
- **A plugin is read only if its files match the catalogue.** At start, every installed folder is hashed. A copy of a
  plugin the catalogue offers whose files are not the catalogue's is replaced from the catalogue, and logged; a folder
  the catalogue does not know is refused, and logged; neither's files are ever served. The files read are kept in
  memory and served from there, so they cannot be changed between the check and the page.
- **The Studio keeps its own plugins current.** At start, a required or default plugin not yet installed is installed
  (a first start after v0.1, or after userData was cleared), and an installed plugin whose catalogue version changed
  with an update of the Studio is installed again at the new version. A plugin the person uninstalled stays
  uninstalled: `userData/plugins/removed.json` lists them.
- **Removing a plugin keeps everything else whole.** A required plugin cannot be uninstalled. Uninstalling a voice the
  person set up removes its settings and its key with it, after the person confirms; a film that names it plays its
  kept speech and says the voice is not one the Studio speaks through. A model preset can go at any time: a provider
  saved from it is the person's own copy.
- `oms` installs nothing: it reads its packed plugins as the Studio's catalogue holds them.

## Reason

Copying into userData and reading back from there is the path a downloaded plugin will take, so building it now with
the Studio's own plugins tests it before anything from outside uses it. The digest check is what makes that path
safe while plugins are only the Studio's own: a copy that was tampered with is refused rather than run. The folder
being the truth, and `removed.json` only recording a person's choice, keeps the state small and lets a person repair
it by deleting `userData/plugins/`.

## Cost

- Every start hashes the installed plugins (about 30 small files today).
- The catalogue's digests are only as trustworthy as the Studio's own signature, which a build without signing
  secrets lacks; a remote catalogue will need a signature of its own before anything is downloaded.
- `userData/plugins/` is new state on people's machines, and a format the Studio now reads (the folder layout,
  `removed.json`).
