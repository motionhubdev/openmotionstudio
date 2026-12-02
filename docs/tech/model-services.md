# Model services

> **Status:** Current · **Updated:** 2026-12-02

How the built-in agent's model services are offered, connected and kept: the catalogue built on models.dev, the
Models form, what reaches the disk, and the order the work landed in ([ADR 0031](../adr/0031-a-model-service-is-picked-from-a-catalogue-built-on-models-dev.md)).

## Conclusion

Built in four steps (2026-12-02), each passing the gate on its own:

| Step | What lands | What goes |
| --- | --- | --- |
| 1. The catalogue | `pnpm models`, the snapshot and overlay, `catalogue.ts` in the main process, `Providers.catalogue` | nothing yet |
| 2. The form | Models → Add as tiles, ways in, key, model list; by address with the picture test | the form's name, protocol, address and images fields up front |
| 3. Presets out | marks from the catalogue | `plugins/model/`, the `model` kind (Settings → Plugins' Model Providers tab lists the catalogue's makers instead) |
| 4. Images only | the agent always sends pictures | `images`, `toChat`'s and `markedMessage`'s words-only paths |

## The catalogue

```
apps/desktop/src/main/models/
  overlay.ts       the Studio's own: makers in order, each way in (models.dev id, region, billing), protocol and
                   address where the Studio's differ from models.dev's, each way in's default model, Chinese names
  snapshot.json    written by `pnpm models`: for each way in, its models.dev name, address, package, and the models
                   that read images and call tools (id, name, context, output limit, cost, reasoning options,
                   release date), newest first; committed
  catalogue.ts     the two read together: makers with their ways in, each with its protocol, address and models
apps/desktop/scripts/models.mjs   fetches https://models.dev/api.json, filters, writes snapshot.json
```

The makers and ways in it starts with, from models.dev as of 2026-12-02:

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
output is text. A plan's prices are zero in models.dev: the form says it is paid by the subscription, not "free".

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
agent menu, in two levels. The first lists the person's own coding agents and the built-in agent's model services side
by side, under their own small names with a fine rule between them, each with its mark, its name and the model it runs on, the one in use checked. One that cannot run (an agent
not installed or signed in, a service with no key) is no control itself: its mark grey, its words faint, it says why,
and only its Set up button acts, opening Settings on it (`provider` or `agent` in `SettingsTarget`), so what can run
stands out. Opening one that can shows its details, headed by its name and
what it is (its version, its billing) and a way to its settings:
its models as a list (`ModelList` in `model-service.tsx`), filtered by what is typed above them when there are more than
twelve, each with its context, and, on a pay-as-you-go way in only, its price on the right; a coding agent's also has
its effort, every one side by side on a row beneath its models, one click taking it. Picking a model makes it that agent's (`saveAgentSettings`) and the agent the project's, or that service's
(`saveProvider`), the service the one in use and the built-in agent the project's. A model by address not yet shown a
picture is shown one as it is picked, and refused, with the reason, if it cannot say its colour. Nothing on disk
changed for it.

A service by its address or on this machine lists its own models (`serviceModels`), less those it says cannot read
images or call tools: OpenRouter-style listings by `architecture.input_modalities` and `supported_parameters`, LM
Studio by its `/api/v0/models` type (`vlm`) and capabilities (`tool_use`), Ollama by `/api/show` capabilities (`vision`,
`tools`). A model none of them says anything of is listed; the picture test asks it.

## What reaches the disk

`settings.json`'s providers keep `id`, `name`, `protocol`, `baseUrl`, `model`; gain `offering` (models.dev id) for a
catalogue way in; lose `images` (dropped when written, ignored when read). `keys.json` is unchanged. A provider whose
model its way in does not offer, or one by address saved before the picture test, reads `needsModel: true` in
`ProviderView`, shows "Pick a model that reads images" and is not run until it is changed; it is never rewritten
without the person. A provider saved before ADR 0031 names no way in: it is read as the way in at its address, if the
catalogue has one there (so a Kimi saved on `api.moonshot.cn` on a model that reads images goes on as it was), and
takes that way in when it is next saved.

## IPC

`Providers.presets` becomes `Providers.catalogue` (makers, ways in, models, marks). `ProviderInput` loses `images` and
gains `offering`. `testProvider` takes the picture test for a provider by address. `serviceModels(input)` lists a
service's own `/models`, for one by address. No other channel changes.

## What the tests pin

The filter (a model without image input, tool calls, or deprecated is never offered); the overlay against the
snapshot (every way in exists, every default is offered); a provider read from a `settings.json` written before
(with `images`, without `offering`) keeps working when its model is offered and reads `needsModel` when not; the
picture test's verdict on a right, a wrong and a refusing answer; the form saving only a key and a model for a
catalogue way in.

## Risks

- **models.dev moves**: an id renamed or a model dropped breaks the overlay; `pnpm models` fails on any way in or
  default it cannot find, so a stale overlay never ships.
- **A wrong capability**: a model models.dev says reads images that does not would fail at its first still; the
  service's error is shown as it is.
- **Breaking saved providers**: said in the changelog, and in Models on the provider itself, with the one action.
