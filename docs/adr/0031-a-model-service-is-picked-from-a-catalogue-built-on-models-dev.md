# 31. A model service is picked from a catalogue built on models.dev

> **Status:** Superseded by [0044](0044-a-model-services-models-come-from-openmotion-studio.md) for where the models come from · **Date:** 2026-12-02

How a person connects the built-in agent to a model service: by picking a maker, the account they hold there and a
model from a catalogue the Studio ships, built on models.dev, with only models that read images and call tools.

## Context

Connecting a service today takes three places and six fields. A preset is a plugin ([ADR 0028](0028-the-studios-providers-and-skills-are-plugins-of-its-own.md)),
installed from Settings → Plugins ([ADR 0029](0029-a-plugin-is-installed-from-a-catalogue-the-studio-trusts.md));
Models then asks for a name, a protocol, an address, a model, a key and whether the model reads images. Most of it is
known before the person types anything, and what they must know is the one thing the form does not help with: which
model to name, since several presets leave it empty for services that rename their models often.

A maker often has more than one way in, each with its own address, models and prices: a mainland and an international
account, and a subscription plan beside metered billing (Kimi's Coding Plan, MiniMax's Token Plan, the Coding Plans of
Alibaba and Zhipu). The Kimi preset points at the mainland address only; MiniMax's voice asks for its site in a field.

[models.dev](https://models.dev) (MIT, maintained by the SST team, used by opencode) publishes this as data:
`https://models.dev/api.json` keys each way in as its own provider (`moonshotai`, `moonshotai-cn`,
`kimi-code-plan-cn`, `minimax-cn-coding-plan`, `zai-coding-plan`…), with its `api` address, the AI SDK package that
says its protocol (`@ai-sdk/anthropic` or an OpenAI-compatible one), and each model's `modalities`, `tool_call`,
`limit`, `cost`, `release_date` and `status`. The DSH Teamwork platform builds its provider picker on it: one tile a
maker, each way in an entry of models.dev with a `region` (`cn`, `global`) and a `billing` (`metered`, `plan`), the
admin choosing those two and pasting a key.

The Studio's agent looks at its own work: `still` returns frames, and marks reach it as pictures. A model that cannot
read them gets the marks described in words instead, a second path the person must opt into with a checkbox, and
which every turn on such a model makes worse. On 2026-12-02 every way in the Studio would offer has at least one model
that reads images and calls tools (DeepSeek has one, `deepseek-flash`).

## Decision

- **The Studio ships a catalogue of model services**, built from a snapshot of models.dev and an overlay of the
  Studio's own: which makers it offers and in what order, each maker's ways in (a models.dev provider id, its region
  and billing), the protocol where the package does not say it or the Studio speaks another (OpenAI has no address in
  models.dev; Gemini is reached at its OpenAI-compatible address), each way in's default model, the Chinese of each
  name, and each maker's mark. `pnpm models` fetches models.dev and writes the snapshot, filtered to the catalogue's
  ways in and to the fields the Studio reads, into the repository; the Studio never fetches models.dev at run time.
- **A model service is no longer a plugin.** The `model` plugin kind, its eleven plugins and Settings → Plugins' tab
  for it go; nothing is installed to connect a service. Voices and coding agents stay plugins: they carry code or name
  programs to run, which is what installing from a trusted catalogue guards.
- **The built-in agent runs only on a model that reads images and calls tools.** A way in offers the models of its
  models.dev provider whose `modalities.input` holds `image`, whose `tool_call` is true and whose `status` is not
  `deprecated`, newest first after its default. The `images` setting, its checkbox and the agent's words-only path for
  marks and stills go.
- **Connecting a service is picking, then a key.** Models → Add shows a tile a maker; a maker with more than one way
  in asks for its region and billing as two choices, saying a plan needs the plan's own key; then the key, then the
  model from the list, its default already chosen, with its context and price shown. Saving makes one small call with
  the key, and says what is wrong if it fails. The service is named after the maker and its way in; a second account
  of the same way in is named in the form's advanced part, with the address and protocol.
- **A service the catalogue does not list** is added by its address: protocol, address, key and a model ID, chosen from
  the service's own `/models` where it lists them. A server on this machine (Ollama, LM Studio) is one with no key.
  Since nothing says whether such a model reads images, saving sends it a small picture of one colour and asks which;
  a model that does not answer it is refused, saying the Studio needs one that reads images.
- **On disk**: a provider in `settings.json` keeps its name, protocol, address and model, gains `offering` (the
  models.dev id of its way in; none for an address added by hand), and loses `images`, which is ignored when read. A
  saved provider whose model is not one its way in offers, or one added by hand before this, is shown as needing a
  model that reads images, and is not run until one is chosen (or, by hand, until the picture is answered).

## Reason

Everything the form asks but the key and the choice of account is the catalogue's to know, and models.dev already
keeps it, under the names DSH Teamwork uses too. A snapshot keeps the Studio's one network rule and works offline, at
the cost of new models waiting for a release, which the by-address path covers. Making a model that reads images the
floor removes a setting nobody can answer without looking it up, and a degraded path the agent's best work never
takes.

## Cost

- The catalogue is only as right as models.dev and as new as the last release; a maker's new model is reached by
  address until then.
- A provider saved on a model that does not read images stops running after the update until another model is picked
  (Breaking, in the changelog). Text-only models, among them the cheapest, are no longer offered.
- The overlay is the Studio's to keep: a maker that adds a way in, or moves an address, is a change to it.
- ADR 0028's model presets and ADR 0029's optional presets are superseded for this kind; the plugin manifest, its
  tests and Settings lose a kind.
