# Model services

> **Status:** Current · **Updated:** 2026-12-18

How the built-in agent's model services are offered, connected and kept: the catalogue built on models.dev, the
Models form, what reaches the disk, and the order the work landed in ([ADR 0031](../adr/0031-a-model-service-is-picked-from-a-catalogue-built-on-models-dev.md),
[ADR 0044](../adr/0044-a-model-services-models-come-from-openmotion-studio.md)).

## Conclusion

Built in four steps (2026-12-02), each passing the gate on its own:

| Step | What lands | What goes |
| --- | --- | --- |
| 1. The catalogue | `pnpm models`, the snapshot and overlay, `catalogue.ts` in the main process, `Providers.catalogue` | nothing yet |
| 2. The form | Models → Add as tiles, ways in, key, model list; by address with the picture test | the form's name, protocol, address and images fields up front |
| 3. Presets out | marks from the catalogue | `plugins/model/`, the `model` kind (Settings' Add an assistant offers the catalogue's service tiles instead) |
| 4. Images only | the agent always sends pictures | `images`, `toChat`'s and `markedMessage`'s words-only paths |
| 5. Models from the site (2026-12-08) | `/api/models` on openmotion.studio, asked by `catalogue.ts` | `pnpm models`, `snapshot.json`, matching a provider to a way in by its address |

## The catalogue

```
apps/desktop/src/main/models/
  overlay.json     the Studio's own: makers in order, each way in (models.dev id, region, billing), protocol and
                   address where the Studio's differ from models.dev's, each way in's default model, Chinese names
  marks/           each maker's mark
  catalogue.ts     the overlay read with what openmotion.studio answers: makers with their ways in, each with its
                   protocol, address and models
motionhubdev/openmotionstudio-web: site/worker.js   GET /api/models?ways=a,b, read from https://models.dev/api.json
```

`GET https://openmotion.studio/api/models?ways=<id>,…` (at most 64 models.dev provider ids) answers
`{ taken, ways: { <id>: { name, baseUrl, protocol, models: [{ id, name, context?, cost?, released? }] } }, missing }`,
newest model first. The Worker reads models.dev with an hour's edge cache and the answer is cached five minutes; an
Anthropic address ends before `/v1`, which the client adds. The main process asks for every way in off this machine
as the app starts and again when a reading finds the answer an hour old. A first read waits up to five seconds;
the view then follows any outstanding refresh without holding up the rest of Settings. The last valid models stay in
memory on failure. The model, playbook and motion catalogues retry temporary connection failures after one second
and then three seconds. Background reads keep a failure for 30 seconds; **Retry** and getting back online bypass
that delay and share any pending request. Local diagnostics record the public endpoint, preferred proxy type, attempt,
duration and result, not query strings, proxy addresses or credentials. Where the
overlay gives an address or protocol, it wins over the site's. `OMS_MODELS_API` points a development build at a local
copy of the site (`npm run dev` in openmotionstudio-web).

The makers and ways in:

| Maker | Ways in (region · billing) |
| --- | --- |
| Anthropic | `anthropic` |
| OpenAI | `openai` (address the overlay's: models.dev gives none) |
| Google Gemini | `google` (OpenAI-compatible address, the overlay's) |
| DeepSeek | `deepseek` |
| Kimi | `moonshotai-cn` (cn · metered), `moonshotai` (global · metered), `kimi-code-plan-cn` (cn · plan), `kimi-code-plan-global` (global · plan) |
| MiniMax | `minimax-cn`, `minimax`, `minimax-cn-coding-plan`, `minimax-coding-plan` (Anthropic protocol, as models.dev gives it) |
| Qwen | `alibaba-cn`, `alibaba`, `alibaba-coding-plan-cn`, `alibaba-coding-plan` |
| GLM | `zhipuai` (cn), `zai` (global), `zhipuai-coding-plan`, `zai-coding-plan` |
| Volcano Engine | `volcengine` |
| SiliconFlow | `siliconflow-cn` |
| OpenRouter | `openrouter` |
| On this machine | Ollama, LM Studio: no models.dev list; the server's own, with the picture test |

A model is offered when `modalities.input` holds `image`, `tool_call` is true, `status` is not `deprecated` and its
output is text: the Worker filters, so a correction to the filter lands with the site, not a release. A plan's prices are zero in models.dev: the form says it is paid by the subscription, not "free".

## The form

- **Add** shows the makers as tiles (mark and name). Picking one shows, when it has more than one way in, **Region**
  (Mainland China · International) and **Billing** (Pay as you go · its plan's name), only the pairs it has; a plan says
  to use the key its subscription made.
- **Key**, then **Default model**: a select of the way in's models, its default chosen, each with its context and, metered, its
  price per million tokens. Save calls the service once with the key (`test-connection.ts`) and shows its answer.
- **Advanced** (folded): the name (the maker's and way in's by default; renamed for a second account of the same way
  in), and, read-only for a catalogue way in, the protocol and address.
- **By address**: protocol, address, key (none for this machine), and a model from the service's `/models` where it
  answers, else typed. Saving sends a 64×64 picture of one colour and asks its colour in one word; a model that does not
  name it is refused, saying the Studio needs a model that reads images.

## Choosing a model where the agent is

A service is an account: its key is given once. Its model is a choice made where the agent runs, in the assistant's
agent menu, in two levels, 300px wide at the message box's left edge and placed in the window, over the stage, so a
narrow panel never cuts it off. The first lists the person's own coding agents and the built-in agent's model services side
by side, under their own small names with a fine rule between them, each with its mark, its name and the model it runs on, the one in use checked. One that cannot run (an agent
not installed or signed in, a service with no key) is no control itself: its mark grey, its words faint, it says why,
and only its Set up button acts, opening Settings on it (`provider` or `agent` in `SettingsTarget`), so what can run
stands out. Opening one that can shows its details, headed by its name and
what it is (its version, its billing) and a way to its settings:
its models as a list (`ModelList` in `model-service.tsx`), six at a time with the rest scrolling, opened on the one in
use and filtered by what is typed at the right of the list's title and grouped by maker (`byMaker`, known by the model's name,
in the order the list first names them, Other last) when there are more than twelve; an agent's models in its own
order, its default tagged where it says which (Codex's `isDefault`), and a service's own listing in family order
(`familyOrder`: words A to Z, numbers from the largest); each with its context, and, on a pay-as-you-go way in only, its price on the right; a coding agent's also has
its effort beneath its models, a track of its steps from weakest to strongest with the one taken named above it (a
click or a drag takes a step, the arrow keys move by one, and a button gives the choice back to the agent's default). Picking a model makes it that agent's (`saveAgentSettings`) and the agent the project's, or that service's
(`saveProvider`), the service the one in use and the built-in agent the project's. A model by address not yet shown a
picture is shown one as it is picked, and refused, with the reason, if it cannot say its colour. Nothing on disk
changed for it.

A service by its address or on this machine lists its own models (`serviceModels`), less those it says cannot read
images or call tools: OpenRouter-style listings by `architecture.input_modalities` and `supported_parameters`, LM
Studio by its `/api/v0/models` type (`vlm`) and capabilities (`tool_use`), Ollama by `/api/show` capabilities (`vision`,
`tools`). A model none of them says anything of is listed; the picture test asks it.

## What reaches the disk

`settings.json`'s providers keep `id`, `name`, `protocol`, `baseUrl`, `model`; gain `offering` (models.dev id) for a
catalogue way in; lose `images` (dropped when written, ignored when read). `keys.json` is unchanged. A provider on a
catalogue way in runs on the model and at the address it was saved with, whatever the site answers later or whether it
answers at all: the way in vouched for the model when it was chosen, and a change that keeps the way in and model keeps
them offline too. One by address not yet shown the picture, and one saved before ADR 0031 (which names no way in and
is read as one by address), reads `needsModel: true` in `ProviderView`, shows "Pick a model that reads images" and is
not run until it answers the picture test or is chosen again from the catalogue; it is never rewritten without the
person.

## IPC

`Providers.presets` becomes `Providers.catalogue` (makers, ways in, models, marks), with `catalogueError` when the
site could not be asked. `ProviderInput` loses `images` and
gains `offering`. `testProvider` takes the picture test for a provider by address. `serviceModels(input)` lists a
service's own `/models`, for one by address. No other channel changes.

## What the tests pin

The filter and the answer's shape, in openmotionstudio-web's `tests/worker.test.mjs`; the app's one asking for every
way in with nothing about the person, the overlay's order, address and default over the site's, a malformed answer
dropped, and a failure said and not asked again at once (`catalogue.test.ts`); a saved provider running offline and
on a model the site no longer lists, and none new set up offline (`providers.test.ts`); a provider read from a
`settings.json` written before (with `images`, without `offering`) reading `needsModel`; the
picture test's verdict on a right, a wrong and a refusing answer; the form saving only a key and a model for a
catalogue way in.

## Risks

- **models.dev moves**: an id renamed leaves its way in without models (the site names it in `missing`) until the
  overlay changes in a release; a default it no longer lists leaves the newest model chosen instead.
- **openmotion.studio or models.dev is down**: no new catalogue provider can be set up, and the form says why; every
  saved one runs, and one by address can be added.
- **A wrong capability**: a model models.dev says reads images that does not would fail at its first still; the
  service's error is shown as it is.
- **Breaking saved providers**: said in the changelog, and in Models on the provider itself, with the one action.
