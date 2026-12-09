# 44. A model service's models come from openmotion.studio

> **Status:** Accepted · **Date:** 2026-12-08

Where the Studio learns which models each way in of its catalogue offers, now that a snapshot shipped with a release
is a release behind.

## Context

[ADR 0031](0031-a-model-service-is-picked-from-a-catalogue-built-on-models-dev.md) made the catalogue an overlay of
makers and ways in, read with a snapshot of models.dev that `pnpm models` wrote into the app. A snapshot works offline,
but a model released after it waits for the next release: MiniMax-M4 came out on 2026-12-03, a day after the snapshot,
so every MiniMax way in offered one or two older models and the Token Plan only MiniMax-M3.1-Flash. openmotion.studio,
the site the app is downloaded from, is a Cloudflare Worker the project runs (`motionhubdev/openmotionstudio-web`).

## Decision

- **The site answers the models.** `GET https://openmotion.studio/api/models?ways=<id>,<id>…` (models.dev provider
  ids, at most 64) answers `{ taken, ways: { <id>: { name, baseUrl, protocol, models } }, missing }`. The Worker reads
  models.dev's `api.json`, cached at the edge for an hour, and keeps the models the built-in agent can run on: they read
  images, call tools, answer in text and are not deprecated. Each model keeps its id, name, context window, price per
  million tokens in and out, and release date. The answer is cached for five minutes.
- **The app keeps the list of makers.** `overlay.json` stays in the app: each maker, its mark, and its ways in with
  their region, billing and default model, and the address and protocol of the few whose models.dev entry is not the
  one the Studio speaks to (Anthropic, OpenAI, Gemini) or that run on this machine (Ollama, LM Studio). Where the
  overlay gives an address or protocol, it wins over the site's. `snapshot.json` and `pnpm models` go.
- **The main process asks.** It asks once as the app starts and again an hour later when the catalogue is next read;
  a reading waits for an asking under way at most five seconds. A failed asking is kept for 30 seconds, so an offline
  Settings page does not wait on each reading, and the catalogue is the makers with no models and the reason, which
  the form says. Nothing about the person goes with the request: no id, no key, no project.
- **A saved provider runs on the model it was saved with.** Its way in vouched for the model when it was chosen, so it
  is never stopped because a later list leaves the model out, or because the list could not be had. A provider with
  no way in (added by its address, or saved before ADR 0031) needs the picture test, as one added by its address does.

## Reason

The site is the project's own and already trusted to hand out the app; asking it keeps models.dev's shape, the filter
and any correction in one place that changes without a release. Keeping the makers in the app keeps the Settings page
whole offline but for the model lists, and keeps the marks and the order the project chose.

## Cost

- Choosing a catalogue model needs the network: offline, a new catalogue provider cannot be set up, though one added
  by its address can, and every saved provider still runs.
- openmotion.studio is on the path of setting a provider up: if the site or models.dev is down, no list.
- A provider saved before ADR 0031, which names no way in, is no longer matched to one by its address: it needs the
  picture test once, or to be chosen again from the catalogue.
- The Worker is code in a second repository, deployed with the site.
