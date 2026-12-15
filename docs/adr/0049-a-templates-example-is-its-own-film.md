# 49. A template's example is its own film

> **Status:** Superseded by [0055](0055-a-playbooks-example-is-a-whole-film-made-from-it.md) for its example · **Date:** 2026-12-11

What a template ([0047](0047-a-template-keeps-its-makers-method-and-the-persons-lessons.md)) shows a person before they
use it, and which pictures every template carries.

## Decision

- **A template's example is its own film, played from its source.** Its page builds `files/film.tsx` with the Studio's
  bundler and plays it on Home's `oms-preview:` scheme, in a sandboxed frame like any film
  ([0004](0004-a-films-code-runs-in-a-sandboxed-frame-on-its-own-scheme.md)). No template carries a video of itself:
  the built-in templates' bundled MP4s and the catalog's `preview` are gone, replacing that part of
  [0048](0048-templates-travel-as-omt-from-openmotion-studios-catalog.md), and the renderer reaches openmotion.studio
  only for template posters.
- **A template is never written to build its example.** The build goes to a folder of the Studio's own in the system's
  temp, which goes with Home's session; a built-in template builds from a copy, since the bundler cannot read the app's
  archive. Home's scheme serves only the newest example asked for: its files and its build.
- **A template that leaves media to each film plays the newest film made from it instead.** When its code names media
  it does not keep, or its `leave` names folders, and a film from it is in the library, that film is the example, said
  as such on the page; with none, its own film plays without the media, and the page names what is missing. Carrying a
  film back shows that film as the example before anything is written.
- **Every template carries `cover.jpg`**, a JPEG beside its `template.json`, and every `.omt` carries it and
  `files/film.tsx`: `installTemplate` refuses one without them, `packTemplate` refuses to share one without a cover,
  and saving a film as a template takes its cover first. The person sets the cover of one of My templates from a frame
  of its example, a film made from it, or a picture; carrying a film back takes the film's when asked. A cover chosen
  for a copy of a built-in or catalog template is marked `coverChosen` and kept when its maker's update arrives; the
  mark never travels.

## Why

A video of a template is out of date the moment the template changes, and a template of the person's own changes with
every film carried back to it: they had no video at all. The source is always there and is what a new film starts
from, so playing it shows exactly what the person gets. The Studio already builds and plays a film safely; Home needs
only a scheme serving one build.

## What it costs

- An example takes a build (about a second) before it plays; a card shows the cover only.
- A template whose films each bring their own footage plays fully only once a film has been made from it, and only on
  the computer that film is on.
- A catalog template plays only once downloaded: its page before that shows the poster.
- A `.omt` without a cover, which an earlier Studio could share, no longer installs. Templates in My templates without
  one still list; the page asks for a cover before sharing.
