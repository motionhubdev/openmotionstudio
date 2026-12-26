// The one surface the renderer reaches the main process through. The preload script
// implements it with ipcRenderer on the channels below; the main process registers a
// handler for each and validates whatever the renderer sends.

import type { Plan as AgentPlan, PlanStep } from '@motionhub/harness/plan';
import type { Tokens } from '@motionhub/harness/tokens';

export type { PlanStep };
export interface Project {
  /** The folder's name, as the Studio shows it. */
  name: string;
  /** The absolute path of the folder. */
  path: string;
  /** The path as the Studio shows it: the home folder written `~`. */
  display: string;
  /** Whether it holds a film (film.tsx); a folder that does not is offered one. */
  film: boolean;
  /** The film's title, film.md's first heading (docs/prd/film-titles.md); none while the film has none. */
  title?: string;
  /** An unconfirmed working title. Empty for a new blank film; absent on older projects and confirmed films. */
  provisionalTitle?: string;
}

/** The display name, without the localized status badge. */
export const projectTitle = (project: Project): string => project.title ?? (project.provisionalTitle || project.name);

/** The film's bundle, rebuilt whenever a file it imports changes. */
export interface BuildResult {
  ok: boolean;
  /** Counts builds, so a page can ask for the bundle it was told about. */
  version: number;
  /** The bundler's errors, formatted as it prints them. */
  errors: string[];
  /** Public bundle names mapped to their unambiguous project media inputs, never absolute paths. */
  mediaInputs?: Record<string, string>;
  /** Where the film's final verification stands for this build (film/verify.ts): told by the Studio's main process. */
  verification?: Verification;
}

/** A film's final verification: passed at its content revision, stale since it changed, or never passed. */
export type Verification = 'verified' | 'stale' | 'unverified';

/** A motion in motionhub.dev's catalogue. */
export interface CatalogueMotion {
  /** `@<scope>/<slug>`. */
  id: string;
  version: string;
  name: string;
  line: string;
  /** What it is for, in its own words, or ''. */
  fit: string;
  tags: string[];
  /** The poster's address, or null. */
  poster: string | null;
  /** Its page on motionhub.dev. */
  page: string;
}

/** A motion the open project holds, in motions/. */
export interface ProjectMotion {
  /** `@<scope>/<slug>` for one taken from the hub, its folder's name for the project's own. */
  id: string;
  /** Its folder, relative to the project. */
  path: string;
  name: string;
  line: string;
  /** The version the lock records, or null. */
  version: string | null;
  fromHub: boolean;
  /** Whether the film's code uses it. */
  used: boolean;
  /** Its poster, relative to the project, or null. */
  poster: string | null;
}

/** What a motion in the project holds, for its page in the motion panel. */
export interface MotionDetail {
  motion: ProjectMotion;
  /** Its MOTION.md, as written. */
  markdown: string;
  /** Its colour tokens, by name. */
  colors: { name: string; value: string }[];
  /** Its components, from each file's `meta`. */
  components: { file: string; name: string; purpose: string; line: string; preview: string | null }[];
}

/** The wire protocols a model service may speak: Anthropic Messages, or OpenAI Chat Completions. */
export type Protocol = 'anthropic' | 'openai';

/** A model provider as the renderer sees it: never its key. */
/**
 * Which agent a project talks to: `built-in`, the Studio's own on the active provider, or the id of an installed agent
 * plugin, the person's own coding agent (ADR 0008, ADR 0030), as `claude`, `codex` or `kimi`.
 */
export type AgentKind = string;

import type { AgentProtocol, PluginSetting } from '../../../../plugins/sdk/plugin';
export type { AgentProtocol };

/** Where a person's own coding agent stands: not installed, too old, installed but not signed in, or ready. */
export type HarnessState = 'unknown' | 'missing' | 'old' | 'signed-out' | 'ready';

/** A person's own coding agent as the composer and Models show it. */
export interface HarnessView {
  /** Its plugin's id. */
  kind: AgentKind;
  name: string;
  /** How the Studio drives it, which decides what the panel offers (Claude Code takes words mid-turn). */
  protocol: AgentProtocol;
  mark: PluginMark | null;
  state: HarnessState;
  version?: string;
  /** What to do about a state that is not ready, in a few words. */
  hint?: string;
  /** The vendor's own page for installing or updating it, for a state that needs one. */
  link?: string;
}

/**
 * How the person runs their own coding agents, kept in the app's settings.json. An empty string leaves the choice to
 * the agent itself (its own default model or effort).
 */
export type AgentSettings = Record<AgentKind, AgentChoice>;

/** How the person runs one coding agent. */
export interface AgentChoice {
  /** A model the agent offers, or for Claude Code an alias (`opus`, `sonnet`…) or a full model name. */
  model: string;
  effort: string;
  /** Claude Code: the model it turns to when its own is overloaded. */
  fallbackModel?: string;
  /** Claude Code: the most a turn may spend, in US dollars (`--max-budget-usd`); null for no cap. */
  budgetUsd?: number | null;
}

/** A voice provider a film's lines can be spoken through (ADR 0012): a voice plugin's id (ADR 0028), as `azure`. */
export type VoiceKind = string;

export type SettingsTarget = { models?: boolean; workspace?: boolean; agent?: string; voice?: VoiceKind; provider?: string; maker?: string };

/** A skill's fields as the person reads and writes them (ADR 0065): its SKILL.md's name, description and text. */
export interface SkillFields {
  name: string;
  description: string;
  /** The instructions after the front matter. */
  body: string;
}

/** How a skill came into the library: made in the Studio (or drafted by an agent and saved), or installed from a file or folder by its name. */
export type SkillOrigin = { kind: 'made' } | { kind: 'installed'; from: string };

/** A skill in the person's library, as Settings' Skills and the composer's picker list it. */
export interface SkillView {
  name: string;
  description: string;
  bytes: number;
  origin: SkillOrigin | null;
  /** Why it cannot be named or opened: its SKILL.md missing or refused. */
  broken?: string;
}

/** A skill an agent drafted (`draft_skill`), on a card in the conversation until the person saves it. */
export interface SkillDraft extends SkillFields {
  id: string;
  /** The person's skill it changes, and that skill's instructions when drafted. */
  replaces?: string;
  previous?: string;
}

/** A skill read from a folder or a file the person chose, shown whole before it is installed (installSkill). */
export interface SkillPreview {
  id: string;
  fields: SkillFields;
  /** Its SKILL.md as it will be written. */
  text: string;
  /** What the folder or file held besides SKILL.md, by name: not installed. */
  left: string[];
  /** A skill of that name is in the library already, and installing replaces it. */
  replaces: boolean;
  /** The folder's or file's name. */
  from: string;
}

/** The skills a repository holds, for the person to choose one from, when the address named none. */
export interface SkillChoices {
  /** The address as it was read: `owner/repo`. */
  from: string;
  choices: { name: string; description: string }[];
}

/** Where a skill to install is read from: a dialog's folder or file, what `npx skills add` is given, or another agent's skill. */
export type SkillSource = 'folder' | 'file' | { address: string; skill?: string } | { agent: string };

/** A skill another agent keeps in the home folder (`~/.claude/skills`, `~/.agents/skills`), to import into the person's. */
export interface AgentSkill {
  /** What previewSkill is given for it: never a path. */
  key: string;
  name: string;
  description: string;
  /** Its folder, from the home folder. */
  where: string;
  /** A skill of its name is among the person's already. */
  installed: boolean;
}

/** A plugin as Settings lists it (ADR 0029). */
export interface PluginListing {
  kind: 'voice' | 'skill' | 'agent' | 'mcp';
  id: string;
  /** A product name, never translated. */
  name: string;
  /** What it is for, in English; the manifest's Chinese is the renderer's to show (pluginText). */
  note: string | null;
  version: string;
  installed: boolean;
  /** The Studio needs it: it cannot be uninstalled. */
  required: boolean;
  /** A voice the person set up, whose settings and key go with it. */
  setUp: boolean;
  mark: PluginMark | null;
  translations: Record<string, string>;
  /** A recommended MCP server's: what it is for, whether its tools spend credit, and how to get its key. */
  mcp?: {
    category: 'media' | '3d' | 'research' | 'data';
    costs: boolean;
    /** What it takes: a key (required or optional), none, or a sign-in in the browser (ADR 0034). */
    key: 'required' | 'optional' | 'none' | 'sign-in';
    /** A local server's runtime: it runs on this computer (ADR 0033). */
    local?: McpRuntime;
    /** What the person gives it beside its key, as its form asks. */
    settings?: Record<string, PluginSetting>;
    steps: string[];
    link: string;
    linkLabel: string;
  };
}

/** A voice provider as Models shows it: what is set, never its key, only whether one is. */
export interface VoiceView {
  kind: VoiceKind;
  hasKey: boolean;
  /** Its plugin's settings as the person gave them (Azure's region, MiniMax's site), by the plugin's names. */
  settings: Record<string, string>;
}

/** A voice provider as the form gives it; a key, when given, replaces the stored one. */
export interface VoiceInput {
  kind: VoiceKind;
  key?: string;
  settings?: Record<string, string>;
}

/** What the person lets a tool of an MCP server do: run without asking, ask each time, or not be offered at all. */
export type McpChoice = 'allow' | 'ask' | 'off';

/**
 * A voice the person keeps in My voice (settings.json's `myVoices`): their recording, a clone of a voice made at their
 * provider, or an AI voice they starred; its note, and whether a film with no voice starts with it.
 */
export interface MyVoice {
  /** As a film writes it: `recording:<name>` or `<provider>:<voice id>`. */
  voice: string;
  source: 'recording' | 'clone' | 'ai';
  note?: string;
  default?: boolean;
  clone?: CloneRecord;
}

/** What the Studio keeps of a clone it made: where, from which sample, whose voice, the consent given and its expiry. */
export interface CloneRecord {
  provider: VoiceKind;
  voiceId: string;
  /** The person whose voice it is, when not the person's own. */
  owner: string | null;
  /** The sample's hash, in userData/my-voice/. */
  sample: string;
  consent: { text: string; at: string };
  /** When the provider drops it unless it speaks first (MiniMax), as ISO time. */
  expires?: string;
  /** The provider no longer holds it: it was deleted there or expired. */
  gone?: boolean;
}

/** A recording a clone is made from, kept in userData/my-voice/ until the person deletes it. */
export interface VoiceSample {
  hash: string;
  ext: string;
  /** When it was recorded or chosen, as ISO time. */
  at: string;
  seconds: number;
  /** Its mean and peak level, in dBFS. */
  mean: number;
  peak: number;
}

/**
 * The consent a clone is made after, as the person ticks it: their own voice, or someone else's whose written
 * permission they hold. The main process refuses a clone whose consent is not one of these, in English or Chinese.
 */
export const CONSENT_MINE = 'This is my own voice, and I agree to sending this recording to my voice provider to clone it for my films.';
export const CONSENT_OTHER = 'This is the voice of {0}, who gave me written permission to clone it and reads their consent at the start of this recording.';
/** What the sample opens with when it is someone else's: their consent, in their own voice. */
export const CONSENT_SAID_BY_OTHER = 'My name is {0}, and I agree to my voice being cloned from this recording for films made in OpenMotionStudio.';

/** A clone asked for in Settings: the provider, the sample, the name and owner, and the consent ticked. */
export interface CloneInput {
  provider: VoiceKind;
  /** The sample's hash. */
  sample: string;
  /** What the clone is called at its provider. */
  name: string;
  /** Whose voice it is, when not the person's own. */
  owner: string | null;
  /** The sample's language, `en` or `zh`. */
  language: string;
  /** Whether the provider reduces the sample's noise. */
  denoise: boolean;
  consent: { accepted: boolean; text: string };
}

/** A voice to keep in My voice, or a change to one: its note and whether it is the default. */
export interface MyVoiceInput {
  voice: string;
  note?: string;
  default?: boolean;
}

/** What a local MCP server is started through: Node's npx or uv's uvx, as the person installed it (ADR 0033). */
export type McpRuntime = 'npx' | 'uvx';

/**
 * One of the person's MCP servers (docs/tech/mcp-servers.md, ADR 0032, 0033) as Settings shows it: what settings.json
 * keeps, and the names of the headers sent to it or the variables it is started with. Their values are sealed in
 * keys.json and never leave the main process.
 */
export interface McpServerView {
  id: string;
  name: string;
  /** Whether every agent is given its tools. */
  enabled: boolean;
  /** Reached at an address, or a program on this computer the Studio starts. */
  transport: 'http' | 'stdio';
  /** A remote server's address; empty for a local one. */
  url: string;
  /** A remote server's headers. */
  headers: string[];
  /** A local server's runtime, its arguments (a recommended one's package first), and its variables' names. */
  command?: McpRuntime;
  args?: string[];
  env?: string[];
  /** A recommended server's settings as saved (its region, an app id): never its key. */
  settings?: Record<string, string>;
  /** The person's choice for each tool they set; a tool left out follows its default (McpToolView). */
  tools: Record<string, McpChoice>;
  /** A recommended server installed from the catalogue: its name, address and header are its plugin's, its key the person's. */
  catalogue: boolean;
  /**
   * What it needs before it can connect: a key or another value it is given (a key a recommended server takes
   * optionally is not needed), a sign-in in the browser, or the runtime it is started through; null when nothing.
   */
  needs: 'key' | 'sign-in' | McpRuntime | null;
  /** The person signed in to it in the browser, and the sign-in is kept (ADR 0034). */
  signedIn: boolean;
  /** A recommended server's key is in the keychain: its form says so, whether the key is required or optional. */
  keyStored: boolean;
  mark: PluginMark | null;
}

/** A tool of an MCP server as Settings lists it. */
export interface McpToolView {
  name: string;
  description: string;
  /** The server says the tool only reads; its default is then allow, else ask. */
  readOnly: boolean;
  choice: McpChoice;
}

/**
 * An MCP server as the form gives it, remote (an address and headers) or local (a runtime, its arguments and
 * variables): a header's or variable's value replaces the stored one, and an empty one keeps it.
 */
export interface McpServerInput {
  id?: string;
  name: string;
  enabled: boolean;
  /** Left out, remote. */
  transport?: 'http' | 'stdio';
  url?: string;
  headers?: { name: string; value: string }[];
  command?: McpRuntime;
  args?: string[];
  env?: { name: string; value: string }[];
  /** Each tool's choice; left out, the choices stored are kept. */
  tools?: Record<string, McpChoice>;
}

/** A recommended server as its form gives it: its key replaces the stored one, and an empty one keeps it. */
export interface McpCatalogueInput {
  id: string;
  catalogue: true;
  enabled: boolean;
  key?: string;
  /** Its plugin's settings (a region); left out, those saved are kept. */
  settings?: Record<string, string>;
  tools?: Record<string, McpChoice>;
}

/** A voice a provider offers. */
export interface VoiceChoice {
  /** The provider's own name for it: what a film writes after `provider:`. */
  id: string;
  name: string;
  /** Its language, as `zh-CN`, where the provider says. */
  language?: string;
}

/** What voicing a film did: the lines spoken now, those kept from before, and what the speaking took. */
export interface VoicedFilm {
  spoken: number;
  kept: number;
  characters: number;
  seconds: number;
  /** Words a line spoken now was read otherwise than written (MiniMax's "Sun." as "Sunday"): rewrite and voice again. */
  misread: Misread[];
  /** A film in the person's own voice: the lines asked for that kept their take, never filled over. */
  recorded?: number;
}

/** A take of a line recorded in the Studio: kept in .oms/takes/ and made the line's clip. */
export interface TakeDone {
  line: string;
  /** The take, by its hash. */
  take: string;
  /** The line's clip, in seconds. */
  seconds: number;
  /** What the cleaning cut from the raw take, and what the person put back. */
  cuts: TakeCut[];
  /** When it was transcribed: the share of the line heard as written (0 to 1), and what was heard. */
  heard?: number;
  said?: string;
  /** Something the person should know that did not stop the take: why it was not transcribed. */
  warning?: string;
}

/** Where a line was read in a whole take of the film, in seconds from its start. */
export interface LineMark {
  line: string;
  start: number;
  end: number;
}

/** What a whole take of the film came to: each line's take, and the lines it could not make one of, with why. */
export interface FilmTakeDone {
  lines: TakeDone[];
  failed: { line: string; reason: string }[];
}

/** What importing a folder of clips came to: as a whole take's, and the lines it held no clip for, which keep what they had. */
export interface ClipsDone extends FilmTakeDone {
  missing: string[];
}

/** What importing a recording of the film came to: each line's take, as a whole take's, and what its transcript found. */
export interface RecordedFilm extends FilmTakeDone {
  /** Characters of the script heard as written, 0 to 1, over the whole film. */
  heard: number;
  /** Who transcribed the take, and whether its transcript was the one kept from an earlier import (nothing paid). */
  transcriber: string;
  cached: boolean;
  /** The lines cut though read otherwise than written: what was written, and what was heard (either may be empty). */
  changed: { id: string; changes: { written: string; heard: string }[] }[];
  /** Words heard between the lines that no line holds, and so no clip, with when, in seconds. */
  asides: { text: string; at: number }[];
}

/** How a film's takes are cleaned (`.oms/voice.json`): long pauses shortened, fillers cut, noise reduced. */
export interface Cleaning {
  pauses: boolean;
  fillers: boolean;
  denoise: boolean;
}

/** A stretch the cleaning cut from a raw take, in its time: before or after the speech, a filler, or part of a pause. */
export interface TakeCut {
  at: number;
  seconds: number;
  kind: 'end' | 'filler' | 'pause';
  /** What was heard there, when a word was. */
  heard?: string;
  /** Put back by the person: the clip keeps it. */
  restored?: boolean;
}

/** One take of a line, as `.oms/takes/takes.json` lists it. */
export interface TakeView {
  hash: string;
  /** When it was taken (ISO). */
  at: string;
  seconds: number;
  /** The line's words when it was taken. */
  text: string;
  heard?: number;
  said?: string;
}

/** A line's takes, which one its clip is made from, and what that cut. */
export interface LineTakes {
  line: string;
  takes: TakeView[];
  chosen: string | null;
  /** The chosen take's cuts, from its clip. */
  cuts: TakeCut[];
  /** The clone whose fill is the line's clip now, in place of a take. */
  filled?: string;
}

/** A word the voice said otherwise than it is written, in a line. */
export interface Misread {
  line: string;
  written: string;
  said: string;
}

/** A model a coding agent offers, and the efforts it takes. */
export interface AgentModel {
  id: string;
  name: string;
  efforts: string[];
  /** The effort it runs at when none is chosen. */
  effort?: string;
  /** The model the agent runs when none is chosen, where it says which. */
  default?: boolean;
}

/** The project's agent, the coding agents on this machine and how the person runs them. */
export interface Agents {
  /** The open project's agent; with none open, the one a new project talks to (the last chosen, while it can run). */
  current: AgentKind;
  harnesses: HarnessView[];
  settings: AgentSettings;
  /** Whether the project's agent compacts its conversation on request, so the panel offers Compress. */
  compact: boolean;
}

export interface ProviderView {
  id: string;
  name: string;
  /** Anthropic Messages, or OpenAI Chat Completions. */
  protocol: Protocol;
  /** Where it is reached: for Chat Completions, the address before /chat/completions. */
  baseUrl: string;
  model: string;
  /** The catalogue's way in it was made from (a models.dev provider id); none for one added by its address. */
  offering?: string;
  hasKey: boolean;
  /** Whether the agent can call it: it has a key (or it is on this machine and needs none), and its model will do. */
  ready: boolean;
  /**
   * Its model is not known to read images and call tools (ADR 0031): one its way in does not offer, or, added by its
   * address, one that has not answered the picture test. The agent does not run on it until another is chosen.
   */
  needsModel: boolean;
  /** The mark of its maker in the catalogue, if it has one. */
  mark: PluginMark | null;
}

/** A plugin's mark as the renderer draws it: its SVG icon as a data URL, white on its brand colour (ADR 0028). */
export interface PluginMark {
  url: string;
  background: string;
}

/** A plugin's manifest as the renderer is sent it: with its mark. */
export type Marked<T> = T & { mark: PluginMark | null };

/** A model a way in offers, as models.dev describes it: one that reads images and calls tools. */
export interface CatalogueModel {
  id: string;
  name: string;
  /** Its context window, in tokens. */
  context?: number;
  /** US dollars per million tokens; zero on a plan, whose calls the subscription pays for. */
  cost?: { input: number; output: number };
  released?: string;
}

/** One way into a maker's service: an account's region and how it is paid for, each its own address and models. */
export interface Offering {
  /** Its models.dev provider id, as `moonshotai-cn` or `kimi-code-plan-cn`. */
  id: string;
  region: 'cn' | 'global';
  billing: 'metered' | 'plan';
  protocol: Protocol;
  baseUrl: string;
  /** Its models, its default first; empty for a server on this machine, whose own list is asked of it, and while openmotion.studio has not answered. */
  models: CatalogueModel[];
}

/** A maker in the catalogue of model services (ADR 0031): one tile, with its ways in. */
export interface Maker {
  id: string;
  /** Its name in English and in Chinese: a product's name, as each language writes it. */
  name: string;
  zh: string;
  /** Its subscription's name (`Coding Plan`, `Token Plan`), where it has one. */
  plan?: string;
  /** A server on this machine: no key, its models asked of it, each checked with a picture. */
  local?: boolean;
  mark: PluginMark | null;
  offerings: Offering[];
}

export interface Providers {
  providers: ProviderView[];
  /** The provider the agent runs on, or null. */
  active: string | null;
  /** True where this machine has no keychain and keys are sealed with a fixed secret (Linux without a keyring). */
  weakKeyStorage: boolean;
  /** What a provider can be made from: the catalogue's makers, in its order (ADR 0031), their models from openmotion.studio. */
  catalogue: Maker[];
  /** The last refresh failed. Previously loaded models can still be shown. */
  catalogueError?: string;
  catalogueRefreshing?: boolean;
}

/**
 * A provider to add (no id) or change. A key, when given, replaces the stored one. One from the catalogue names its way
 * in (`offering`), whose protocol and address it takes; one added by its address gives them.
 */
export interface ProviderInput {
  id?: string;
  name: string;
  offering?: string;
  protocol: Protocol;
  baseUrl: string;
  model: string;
  key?: string;
}

import type { VoiceManifest } from '../../../../plugins/sdk/plugin';
import type { Box, PickedElement, Tweakable } from './preview';

/** A place the person marked on the picture, or a stretch of the timeline, sent with their next message. */
export interface Mark {
  /** Seconds into the film. */
  t: number;
  /** Where a stretch marked on the timeline ends; such a mark's box is the whole frame. */
  end?: number;
  /** The marked box, in fractions of the frame. */
  box: Box;
  /** The element picked there, or null for a region dragged out or a stretch of time. */
  element: PickedElement | null;
  /** What the person says should change there; may be empty. */
  note: string;
  /** What the person tried on the picked element on the picture, to be made so in the film. */
  changes?: MarkChange[];
}

/** One property of a picked element as the person changed it on the picture: `text` for its words. */
export interface MarkChange {
  property: 'text' | Tweakable;
  from: string;
  to: string;
}

/** The most files that go with a brief from Home (createProject): as many references as a message carries. */
export const BRIEF_FILES = 8;
/** Maximum size of a non-video input, including a clipboard PNG. */
export const MAX_ASSET_BYTES = 50 * 1024 * 1024;
/** The longest brief a project is created with (createProject): a description, not a document. */
export const MAX_BRIEF = 4000;

/** The longest note a mark carries. */
export const MARK_NOTE = 300;

/** A mark as the conversation shows it once sent: its moment, its note and, for a model that reads images, the frame it saw. */
export interface SentMark {
  t: number;
  end?: number;
  note: string;
  /** The frame the model was sent, as a data: URL. */
  image?: string;
}

/** A source-aware reference, attached separately from the creator's words. */
export interface Reference {
  kind: 'scene' | 'layer' | 'line' | 'asset' | 'motion' | 'issue' | 'code' | 'reference';
  label: string;
  scene?: string;
  layer?: string;
  line?: string;
  time?: number;
  path?: string;
  detail?: string;
  /** Where film.tsx writes it, `film.tsx:12-18`, added when the message is sent; for code, the lines picked. */
  source?: string;
}

/** A file of the open project, as the code view lists it: code it can show, or anything else, listed only. */
export interface ProjectFile {
  /** Relative to the project, with forward slashes. */
  path: string;
  bytes: number;
  /** Whether the code view can show it: text, within the size it reads. */
  text: boolean;
  /** A GLB model's export and freshness (docs/tech/blender-and-live-3d.md, "File and 3D UI"); absent for any other file. */
  model?: ModelFreshness;
}

/**
 * When a GLB was written and the Blender scene it was exported from: `blender/<its name>.blend`, when that file exists and
 * the GLB names Blender's glTF exporter as its generator; null when either is not so (the source is unknown). Outdated
 * when the source was written after the GLB.
 */
export interface ModelFreshness {
  /** When the GLB was last written, in ms since the epoch. */
  modified: number;
  source: string | null;
  outdated: boolean;
}

/** What the code view recognises a file as, by its name and where it sits, for its label, icon and actions. */
export type FileKind = 'blend' | 'script' | 'model' | 'clip';
/** The managed folder whose intermediates (a render's frames, its log) the Studio writes and folds away by default. */
export const MANAGED_DIR = '.oms/jobs/';
/** Whether a project file is a managed intermediate: by where it is, never by its extension, so a person's file never is. */
export const isManaged = (path: string): boolean => path.startsWith(MANAGED_DIR);
/** A Blender scene, a Python script under blender/, a GLB model or a video clip; null for any other file. */
export function fileKind(path: string): FileKind | null {
  const name = path.slice(path.lastIndexOf('/') + 1);
  if (!name.includes('.')) return null;
  const extension = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  if (extension === 'blend') return 'blend';
  if (extension === 'py' && path.startsWith('blender/')) return 'script';
  if (extension === 'glb') return 'model';
  if (REFERENCE_EXTENSIONS.includes(extension)) return 'clip';
  return null;
}

/** Whether a reference points at the picture (a scene, a layer or a line), so it holds only for the build it was taken from. */
export const ofPicture = (ref: Reference): boolean => ref.kind === 'scene' || ref.kind === 'layer' || ref.kind === 'line';

/** The most marks one message may carry. */
export const MAX_MARKS = 5;

/** What a connection test found. */
/**
 * What a connection test found. `sawPicture` is the picture test's verdict, asked of a model added by its address, whose
 * reading of images nothing else says (ADR 0031).
 */
export type ProviderTest = { ok: true; ms: number; calledTool: boolean; sawPicture?: boolean } | { ok: false; error: string };

/**
 * What the person needs to do about a failed turn, when the agent can tell: sign in to their own agent, set it (or the
 * built-in agent's model) up, or raise the cap per turn. The panel's card offers it.
 */
export type NoticeNeed = 'sign-in' | 'setup' | 'cap';

/** How a turn ended, when there is something to say: an error, or a stop. */
export interface Notice {
  limit?: import('./rate-limit').Throttle;
  text: string;
  error: boolean;
  need?: NoticeNeed;
}

export interface SkillExample {
  example: string;
  exampleEn: string;
  output: string[];
  outputEn: string[];
}

export interface OfficialSkill extends SkillCommand {
  listed: boolean;
  sample?: SkillExample;
  latest?: string;
  digest?: string;
}

export interface SkillCommand {
  id: string;
  current?: string;
  name: string;
  nameZh: string;
  description: string;
  descriptionZh: string;
  keywords: string[];
}

/** One entry of the conversation, as the assistant panel shows it. */
export type ChatItem =
  /**
   * The person's message; `steered`, sent while a turn ran and taken into it, so it starts no turn of its own; `at`,
   * when it was sent (milliseconds since 1970), absent from one an earlier release kept.
   */
  | { kind: 'user'; text: string; marks: SentMark[]; refs?: Reference[]; version?: number; steered?: true; at?: number; /** The skills this message named or stopped (ADR 0065). */ skills?: { named?: string[]; removed?: string[] } }
  | { kind: 'assistant'; text: string }
  | {
      kind: 'tool';
      id: string;
      name: string;
      summary: string;
      command?: string;
      at?: number;
      /** For ask_person: the question the agent put to the person, and the answers it offers. */
      ask?: Question;
      interview?: LiveQuestion[];
      result?: { ok: boolean; text: string; image?: string };
    }
  | ({ kind: 'notice' } & Notice)
  /** What an outside agent asked leave to do, and what the person answered. */
  | { kind: 'approval'; approval: Approval; answer?: ApprovalAnswer }
  /** A turn's plan, its latest snapshot: one per turn, kept where the turn first reported it. */
  | { kind: 'plan'; plan: Plan }
  /** A playbook the agent drafted from the film, for the person to read, change and save; `saved`, the name it got. */
  | { kind: 'playbook-draft'; view: PlaybookDraftView; saved?: string }
  /** A skill an agent drafted (ADR 0065), and the name it was saved as. */
  | { kind: 'skill-draft'; draft: SkillDraft; saved?: string }
  /** A divider in the conversation, with what the person was told. */
  | { kind: 'marker'; marker: MarkerKind; text: string }
  /** The film's title changed while an agent worked (film.md's first heading): to `title`, from `was`; none is untitled. */
  | { kind: 'title'; title?: string; was?: string }
  /** Titles an agent proposed (`propose_title`), the recommended first, on a card; `answer`, once the person chose. */
  | { kind: 'title-proposal'; id: string; titles: string[]; why?: string; answer?: TitleAnswer };

/**
 * What the person did with a title card: used a title (one proposed, or their own edit of it) in place of `was`, the
 * title before (none for an untitled film), kept the film's title, or left it open until a later proposal replaced it.
 */
export type TitleAnswer = { used: string; was?: string } | 'kept' | 'replaced';

/**
 * An agent's plan as it stands, whole: each snapshot replaces the one before it in the turn. `revision` rises with
 * each snapshot of a turn, from 1.
 */
export type Plan = AgentPlan & { revision: number };

/** A turn in the conversation that is not a message: what was compacted, recovered, switched or reset, said once. */
export type MarkerKind = 'compacted' | 'recovered' | 'switched' | 'reset';

/** A display hint only. Targets identify existing items, never actions or URLs. */
export const WORKSPACE_NAMES = ['edit', 'assets', 'motions', 'voice', 'browser', 'code', 'playbook'] as const;
export interface WorkspaceRequest {
  workspace: (typeof WORKSPACE_NAMES)[number];
  /** Ephemeral edit hint in film seconds and fractions of the full frame, from top left. */
  preview?: {
    time: number;
    to?: number;
    region?: { x: number; y: number; width: number; height: number };
    label?: string;
  };
  target?: string;
  message?: string;
  participation: boolean;
}

/** What the agent reports while it works. */
export type AgentEvent =
  | { type: 'workspace-request'; request: WorkspaceRequest }
  | { type: 'text'; text: string }
  /** What the agent thinks before it answers, as it streams: shown while the turn runs, and kept nowhere. */
  | { type: 'thinking'; text: string }
  /** The agent lost its model's reply and asks again by itself (`why`, as it says it): shown while the turn runs, kept nowhere. */
  | { type: 'retrying'; why?: string }
  /** A completed turn's optional composer hint, kept separately from chat messages. */
  | { type: 'suggestion'; text: string }
  /** A natural-language task may continue through the current question, just like a selected chip. */
  | { type: 'builtin-task'; id: import('./builtin-commands').BuiltinId }
  | { type: 'tool'; id: string; name: string; summary: string; command?: string; at?: number; ask?: Question; interview?: LiveQuestion[] }
  | { type: 'tool-result'; id: string; ok: boolean; text: string; image?: string }
  /**
   * The question an ask_person call put, said by the Studio's own server that took it: for an agent whose call carried
   * no input the panel can read (Antigravity's), its last ask_person step gets the question it lacks.
   */
  | { type: 'asked'; ask: Question }
  /** An outside agent asks leave to do something beyond its sandbox; the panel answers with answerApproval. */
  | { type: 'approval'; approval: Approval }
  | { type: 'approval-done'; id: string; answer: ApprovalAnswer }
  /** A call to one of the person's MCP servers under way (`label`, as `fal: generate_video`) and what it reports; none once it ends. */
  | { type: 'progress'; label?: string; progress?: number; total?: number; message?: string; /** What progress counts, where it is a count the panel says: real frames of a Blender render, or the bytes of a file save_media fetches. */ unit?: 'frames' | 'bytes' }
  /** The agent's plan, whole (`Plan`); a turn has one source of plans. */
  | { type: 'plan'; plan: Plan }
  /** A playbook the agent drafted from the film (`draft_playbook`), and later the name it was saved as. */
  | { type: 'playbook-draft'; view: PlaybookDraftView }
  | { type: 'playbook-draft-saved'; id: string; name: string }
  /** A skill the agent drafted for the person (`draft_skill`), and later the name it was saved as. */
  | { type: 'skill-draft'; draft: SkillDraft }
  | { type: 'skill-draft-saved'; id: string; name: string }
  /**
   * How much of the model's context window the conversation fills, in tokens, after the latest model call: what that
   * call took in, its cached part included and its answer not; `window`, the model's context window, where known.
   */
  | { type: 'context'; used: number; window?: number }
  /** A divider in the conversation, with what the person is told about it. */
  | { type: 'marker'; marker: MarkerKind; text: string }
  | { type: 'title'; title?: string; was?: string }
  | { type: 'title-proposal'; id: string; titles: string[]; why?: string }
  | { type: 'title-answered'; id: string; answer: TitleAnswer }
  /**
   * `checkpoint` is the History entry of the files the turn wrote, if it wrote any, and `files` how many it changed;
   * `usage`, what the turn took; `unsaved`, what the Studio could not keep for the turn, which leaves its outcome alone.
   */
  | { type: 'end'; notice?: Notice; checkpoint?: string; files?: number; usage?: TurnUsage; unsaved?: string[] };

/** What a turn took: its time from the message to its end, its model calls and tokens, and its model where known. */
export interface TurnUsage extends Tokens {
  seconds: number;
  calls: number;
  model?: string;
}

/** A project's turns, added up from its usage log. */
export interface UsageTotals extends Tokens {
  turns: number;
  seconds: number;
  /** What voicing the film spoke (ADR 0012): the characters a provider bills, and the speech they made, in seconds. */
  voicedCharacters: number;
  voicedSeconds: number;
  /** Seconds of takes a provider transcribed (each take once: a transcript is kept). */
  transcribedSeconds: number;
}

/** Where the latest turn's rows begin: after the person's last message that started a turn, steered words aside. */
export const turnStart = (items: readonly { kind: string; steered?: true }[]): number =>
  items.findLastIndex((item) => item.kind === 'user' && !item.steered) + 1;

/** Display hints have their own transient events, not conversation steps. */
export const isDisplayTool = (name: string) => name === 'suggest_next' || name === 'show_workspace';

/**
 * The conversation with one more of the agent's events in it: its words joined, each tool call and then its result,
 * a divider, and the turn's plan, whose later snapshot replaces the earlier in place.
 */
export function applyEvent(items: ChatItem[], event: AgentEvent): ChatItem[] {
  switch (event.type) {
    case 'text': {
      const last = items[items.length - 1];
      if (last?.kind === 'assistant') return [...items.slice(0, -1), { ...last, text: last.text + event.text }];
      return [...items, { kind: 'assistant', text: event.text }];
    }
    case 'tool':
      if (isDisplayTool(event.name)) return items;
      return [...items, { kind: 'tool', id: event.id, name: event.name, summary: event.summary, command: event.command, at: event.at, ask: event.ask, ...(event.interview ? { interview: event.interview } : {}) }];
    case 'asked': {
      // The last question asked, and only where its step does not say it already (the built-in agent's always does).
      const at = items.findLastIndex((item) => item.kind === 'tool' && item.name === 'ask_person');
      const step = items[at];
      if (step?.kind !== 'tool' || step.ask) return items;
      return items.map((item, i) => (i === at ? { ...step, ask: event.ask } : item));
    }
    case 'tool-result':
      return items.map((item) =>
        item.kind === 'tool' && item.id === event.id ? { ...item, result: { ok: event.ok, text: event.text, image: event.image } } : item,
      );
    case 'end': {
      // What the Studio could not keep is an error of its own; the turn's outcome is the notice's.
      const unsaved: ChatItem[] = (event.unsaved ?? []).map((text) => ({ kind: 'notice', text, error: true }));
      return [...items, ...unsaved, ...(event.notice ? [{ kind: 'notice' as const, ...event.notice }] : [])];
    }
    case 'approval':
      return [...items, { kind: 'approval', approval: event.approval }];
    case 'approval-done':
      return items.map((item) => (item.kind === 'approval' && item.approval.id === event.id ? { ...item, answer: event.answer } : item));
    case 'plan': {
      const turn = turnStart(items);
      const at = items.findIndex((item, i) => i >= turn && item.kind === 'plan');
      const item: ChatItem = { kind: 'plan', plan: event.plan };
      return at < 0 ? [...items, item] : [...items.slice(0, at), item, ...items.slice(at + 1)];
    }
    case 'marker':
      return [...items, { kind: 'marker', marker: event.marker, text: event.text }];
    case 'title-proposal':
      return [...items, { kind: 'title-proposal', id: event.id, titles: event.titles, ...(event.why ? { why: event.why } : {}) }];
    case 'title-answered':
      return items.map((item) => (item.kind === 'title-proposal' && item.id === event.id ? { ...item, answer: event.answer } : item));
    case 'title':
      return [...items, { kind: 'title', ...(event.title !== undefined ? { title: event.title } : {}), ...(event.was !== undefined ? { was: event.was } : {}) }];
    case 'playbook-draft':
      return [...items, { kind: 'playbook-draft', view: event.view }];
    case 'playbook-draft-saved':
      return items.map((item) => (item.kind === 'playbook-draft' && item.view.id === event.id ? { ...item, saved: event.name } : item));
    case 'skill-draft':
      return [...items, { kind: 'skill-draft', draft: event.draft }];
    case 'skill-draft-saved':
      return items.map((item) => (item.kind === 'skill-draft' && item.draft.id === event.id ? { ...item, saved: event.name } : item));
    default:
      return items;
  }
}

/**
 * The agent's question still waiting for its answer, known by its call's id: asked, its call not failed or stopped, no
 * message from the person since (their next message is the answer), and no stop since: a notice that is no error, or
 * the panel's own record of a stopped turn; and no reset since. What else the agent said or did after asking leaves it
 * open. The panel offers its answers; a handoff (film.ts) names it.
 */
export function openQuestion<Turn extends { kind: 'turn'; outcome: string }>(
  items: readonly (ChatItem | Turn)[],
): (Extract<ChatItem, { kind: 'tool' }> & { ask: Question }) | undefined {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i]!;
    if (item.kind === 'user') return undefined;
    if ((item.kind === 'notice' && !item.error) || (item.kind === 'turn' && item.outcome === 'stopped')) return undefined;
    if (item.kind === 'marker' && item.marker === 'reset') return undefined;
    if (item.kind === 'tool' && item.ask) return item.result?.ok === false ? undefined : { ...item, ask: item.ask };
  }
  return undefined;
}

/** Something an outside agent (ADR 0008) asks leave to do beyond its sandbox: a command, files elsewhere, the network. */
export interface Approval {
  id: string;
  title: string;
  /** The command, the paths or the permissions, as the agent gave them. */
  detail: string;
  reason?: string;
  /** The answers offered, where not all three: a card asked again each time is offered once and deny. */
  choices?: ApprovalAnswer[];
  /**
   * What "for this session" allows, kept by the Studio (ADR 0062): answered so, no card of the same scope is put again
   * until the project closes or its agent changes or is reset. `commands`, `outside-edits`, `tool:<name>`,
   * `mcp:<server>/<tool>`, `download:<site>`, `browse:<site>` or `clone`. A card without one keeps no answer.
   */
  scope?: string;
  /** What an answer's button says, where not its usual words: a Blender scene's card offers a new scene as `session`. */
  labels?: Partial<Record<ApprovalAnswer, string>>;
  /** A rule written into a playbook's House rules once answered `once`, which the card offers to take back (undoRule). */
  undo?: { folder: string; rule: string };
}

/** The person's answer to an approval: this once, for the rest of the session, or not. */
export type ApprovalAnswer = 'once' | 'session' | 'deny';

/** The built-in browser as the workspace shows it (docs/tech/built-in-browser.md). */
export interface BrowserState {
  /** The page's address, empty before one is open. */
  url: string;
  title: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  /** Who drives it now: the person, the agent, or a take the agent records. */
  driver: 'person' | 'agent' | 'recording';
  /** How long the take has run, while one records. */
  seconds?: number;
  /** The page edits in force on the page shown, a line each. */
  edits: string[];
  /** The open tabs, in order, and the one shown (whose page the fields above describe), or null when none is open. */
  tabs: { id: string; title: string; url: string; loading: boolean }[];
  active: string | null;
}

/** What the person does from the browser's head: open an address, go back or forward, reload, or stop a take. */
/** What the person does from the browser's head; `go`, back, forward and reload act on the tab shown. */
export type BrowseCommand = { go: string } | 'back' | 'forward' | 'reload' | 'stop' | 'new' | { tab: string } | { close: string };

/** A question waiting for a response inside an active agent turn. */
export interface LiveQuestion {
  question: string;
  options: { label: string; description?: string }[];
  multiSelect: boolean;
}

/** The answer to ask_person is the next user message. */
export interface Question {
  question: string;
  options: string[];
}

export interface HistoryPreview {
  key: number;
  build: BuildResult | null;
  /** What restoring this state would change relative to the working files. */
  changes: { path: string; kind: 'added' | 'modified' | 'removed' }[];
}

export interface Checkpoint {
  restored?: boolean;
  id: string;
  label: string;
  createdAt: string;
  files: HistoryPreview['changes'];
}

export interface FilmIssue {
  id: string;
  /** A reminder is for the person to confirm (a licence, a figure's source): the Studio cannot judge it, and keeps it confirmed. */
  kind: 'build' | 'runtime' | 'layout' | 'export' | 'reminder';
  severity: 'error' | 'warning';
  text: string;
  time?: number;
  scene?: string;
}
/**
 * The steps of each export, in order. An MP4's: the clips' copies to seek in (film/capture.ts seekCopies), opening the headless Chromes that draw, drawing the
 * frames, joining the segments, and mixing the sound into the MP4. A film file's (.oms, oms-file.ts packProject):
 * reading the project's files, gzipping them, and writing the file.
 */
export const EXPORT_STEPS = {
  mp4: ['clips', 'open', 'draw', 'join', 'sound'],
  oms: ['collect', 'compress', 'write'],
} as const;
export type ExportKind = keyof typeof EXPORT_STEPS;
export type ExportStep = (typeof EXPORT_STEPS)[ExportKind][number];

export type MediaChoice = 'full' | 'trim' | 'skip';
export type MediaImportEvent =
  | { id: string; type: 'choose'; files: { name: string; seconds: number; bytes: number }[]; error?: string }
  | { id: string; type: 'progress'; name: string; percent: number; trimming: boolean }
  | { id: string; type: 'done' };

/** How a running export is getting on (onExportProgress). */
export interface ExportProgress {
  /** An MP4 of the film, or the project as a film file. */
  kind: ExportKind;
  /** The share done, 0 to 1. */
  done: number;
  step: ExportStep;
  /** Seconds each step finished took. */
  took: Partial<Record<ExportStep, number>>;
  /** Seconds since the export started on the file chosen. */
  seconds: number;
  /** The frames, once the drawing starts: drawn of all, drawn a second so far, by how many Chromes at once. */
  frames?: { drawn: number; of: number; perSecond: number; stages: number };
  /** Seconds left, while the drawing gives a rate to reckon them by. */
  left?: number;
  /** Segments drawn again after a Chrome's GPU process crashed. */
  redrawn: number;
  /** A film file's files, as they are read: how many of all, and their bytes of all. */
  files?: { done: number; of: number; bytes: number; ofBytes: number };
  /** The file it writes, once chosen, and the sound's preset (shared/export-presets.ts) it is mixed to. */
  file?: string;
  preset?: string;
  settings?: import('./export-presets').ExportSettings;
  /**
   * How it ended: the file written with its size in bytes (an MP4's with what drew it, a film file's with the
   * dot-folders it left out), or why it failed.
   */
  ended?: { file: string; bytes: number; gpu?: boolean; renderer?: string; leftOut?: { path: string; bytes: number }[] } | { error: string };
}

export interface FilmReview {
  version: number;
  issues: FilmIssue[];
  checkedFrames: number;
  film?: import('./preview').FilmInfo;
  /** Every asset the frames drawn loaded (useAsset), by label: each waited for before its frame was photographed. */
  assets?: string[];
}

/** Where a playbook came from (ADR 0047): shipped with the Studio, openmotion.studio's catalog, or the person's own. */
export type PlaybookFrom = 'builtin' | 'catalog' | 'mine';

/** A playbook's source and the version of it a copy holds. */
export interface PlaybookOrigin {
  from: PlaybookFrom;
  id: string;
  version: number;
}

/**
 * Something a playbook's films use beyond the Studio: a voice service, an MCP server (`id` the Studio's catalogue id or
 * the server's name), or an app on the person's computer (`id` its name, as `blender`). Never a key or an account.
 */
export interface PlaybookNeed {
  kind: 'voice' | 'mcp' | 'app';
  /** The service it was made with, as `minimax`; any of the kind will do where there is none. */
  provider?: string;
  id?: string;
  /** What the films use it for, in the maker's words. */
  why: string;
}

/** The playbook a project was made from (`.oms/playbook.json`): its source and version, and its folder in My playbooks once it has one. */
export interface ProjectOrigin extends PlaybookOrigin {
  /** Its name when the project was made from it, to name it where it is gone. */
  name?: string;
  folder?: string;
}

/**
 * A playbook (main/playbooks.ts): `playbook.json`, `PLAYBOOK.md` (its method, the person's rules and its films' lessons)
 * and `files/`, built in or in My playbooks (`~/.oms/playbooks/`).
 */
export interface Playbook {
  /** Where it is: shipped with the Studio (read-only), or in My playbooks. */
  place: 'builtin' | 'mine';
  /** Its folder's name: a built-in id, or a folder in My playbooks. */
  folder: string;
  id: string;
  name: string;
  name_zh?: string;
  summary: string;
  summary_zh?: string;
  /** Its maker's version: a built-in or catalog playbook's is raised only by its maker. */
  version: number;
  /** The oldest Studio it runs in. */
  minStudio?: string;
  /** What its films use beyond the Studio. */
  needs: PlaybookNeed[];
  /** A built-in playbook's film, in seconds. */
  seconds?: number;
  /** Its cover, a JPEG beside its playbook.json: always `cover.jpg`, which every playbook carries. */
  cover?: 'cover.jpg';
  /**
   * The person chose the cover of their copy of a built-in or catalog playbook: an update from its maker keeps it. Never
   * packed into a .omp.
   */
  coverChosen?: true;
  origin: PlaybookOrigin;
  /** YYYY-MM-DD; empty for a built-in playbook. */
  updated: string;
  history: { version: number; date: string; project: string; note: string }[];
  /** What the playbook leaves to each episode, by path: its own footage. */
  leave: string[];
  /**
   * For one in My playbooks: the film the person set as its example (`Set as the example`), by its folder on this
   * computer; the newest whole film made from it where there is none. Never packed.
   */
  example?: string;
}

/**
 * A playbook as the playbooks page lists it: built in, in My playbooks, or on openmotion.studio's catalog to download;
 * what it needs that is missing, and a newer version where there is one.
 */
export interface PlaybookEntry extends Omit<Playbook, 'place'> {
  place: Playbook['place'] | 'catalog';
  /** Its `needs` that this Studio does not have set up. */
  missing: PlaybookNeed[];
  /** Its `minStudio` is newer than this Studio. */
  tooNew: boolean;
  /** For one in My playbooks: a higher version its source (the Studio or the catalog) offers. */
  newer?: number;
  /** For one in My playbooks: how many lessons its playbook holds that the person has not decided on yet. */
  lessons?: number;
  /** Its cover, built in or in My playbooks, as a JPEG data URL. */
  coverImage?: string;
  /** For one on the catalog: its poster on openmotion.studio, and the size of its download. */
  poster?: string;
  bytes?: number;
}

/** What starting from or carrying back to a playbook names: a built-in one by its id, or one in My playbooks. */
export type PlaybookSource = { from: 'builtin'; id: string } | { folder: string };

/**
 * A playbook's example, built on its own oms-preview: host: the playbook's own film, or a film made from it
 * (`film`, its name), when the person asked for that one or the playbook's own files name media they leave to each
 * episode (`unmet`). `key` tells one build from the next.
 */
export interface PlaybookExample {
  build: BuildResult;
  key: number;
  film?: string;
  unmet: string[];
}

/** A chapter of a playbook's PLAYBOOK.md (ADR 0050), by its `## ` heading: whose it is, the maker's or the person's. */
export interface PlaybookMdChapter {
  heading: string;
  text: string;
  /** Its text at the playbook's last version, where it has an earlier one: "" where the chapter was not there. */
  previous?: string;
}

/** A lesson in a playbook's PLAYBOOK.md: new until the person promotes it into a chapter (`to`) or dismisses it. */
export interface PlaybookMdLesson {
  /** Its `### ` heading, `YYYY-MM-DD — what was learned`: what names it. */
  heading: string;
  text: string;
  status: 'new' | 'promoted' | 'dismissed';
  to?: string;
  /** Local display name of the film when the lesson was recorded, never its path. */
  source?: string;
  /** The rule its film's agent suggests it becomes. */
  suggested?: string;
  /** It was added, or decided, since the playbook's last version. */
  changed: boolean;
}

/** What the person decides of a lesson: dismissed, or promoted with `rule` written into chapter `to`. */
export type LessonDecision = { dismiss: true } | { rule: string; to: string };

/** A playbook's PLAYBOOK.md and files, for its page. */
export interface PlaybookTexts {
  /** The playbook's title, its `# ` line. */
  title: string;
  chapters: PlaybookMdChapter[];
  lessons: PlaybookMdLesson[];
  /** What it gives each new film: its files/, by path, with their sizes in bytes. */
  files: { path: string; bytes: number }[];
  /** For one in My playbooks: the versions it keeps, oldest first, and the one each chapter's `previous` is of. */
  versions?: number[];
  against?: number;
}

/** What sharing one of My playbooks would leave out or take in, for the person to choose before it is packed. */
export interface ShareInfo {
  /** Its House rules and lessons, the person's, which a shared playbook carries only when they say so. */
  rules: number;
  lessons: number;
  /** The media its files name that they do not keep: a shared playbook has no films to play its example from. */
  missing: string[];
  /** The film those can be filled from, by its name: the one its example plays, where it has them all. */
  fill?: string;
}

/** What the person chose to share with a playbook. */
export interface ShareChoice {
  rules: boolean;
  lessons: boolean;
  /** Fill the media its files miss from its example film. */
  fill: boolean;
}

/** Where a playbook's new cover comes from: its example's frame at `at` seconds, a film's cover, or a picture the person picks. */
export type CoverSource = { at: number } | { film: string } | 'file';

/** The open project's playbook, as it is now, for its Playbook tab. */
export interface PlaybookStatus {
  playbook: Playbook;
  /** Whether it is in My playbooks, where its rules are the person's to change; else a built-in one no film has taught yet. */
  mine: boolean;
  /** Its House rules, one line each, lit where this film added it (an approved `add_rule`). */
  rules: { text: string; lit: boolean }[];
  /** What it needs, each met or missing on this computer; null for an app, which the Studio does not look for. */
  needs: { need: PlaybookNeed; met: boolean | null }[];
  /** The other films made from it in the library, the newest first, with what each settled. */
  films: { path: string; name: string; settled: string }[];
  /** Its lessons the person has not decided on yet. */
  lessons: number;
  /** This film's film.md, which its agent keeps. */
  filmMd: string;
}

/** An item of a film's playbook's Checklist, with the agent's last check where it made one (`checklist`). */
export interface ChecklistItem {
  item: string;
  ok?: boolean;
  note?: string;
}

/**
 * A playbook drafted from a film (`draft_playbook`), as the person leaves it on the draft panel: its name, summary,
 * PLAYBOOK.md, what it needs, the project's files it keeps, and the folders it leaves to each film.
 */
export interface PlaybookDraft {
  name: string;
  summary: string;
  markdown: string;
  needs: PlaybookNeed[];
  keep: string[];
  leave: string[];
}

/** A draft as the panel shows it, checked against the film: its files with their sizes, and those too large to keep. */
export interface PlaybookDraftView {
  id: string;
  draft: PlaybookDraft;
  files: { path: string; bytes: number }[];
  /** Footage over the size a playbook keeps: each film's own, never kept. */
  tooLarge: string[];
  /** The playbook this film was made from, if any: saving makes a new one, and moves the film unless the person keeps it. */
  from?: string;
}

/** What taking a film's form would change in its playbook's files (`takeForm`). */
export interface FormChanges {
  name: string;
  changed: string[];
  added: string[];
  removed: string[];
  /** The film's own media, new to the playbook, which stay with the film. */
  left: string[];
}

/**
 * A project input. Its original stays private; only explicitly selected material enters media/.
 */
export interface ReferenceVideo {
  /** Entries written before mixed attachments are videos. */
  kind?: Asset['kind'];
  /** Project-relative copy explicitly selected for direct use. */
  mediaPath?: string;
  /** The first 16 hex of the file's SHA-256. */
  id: string;
  /** The file's own name, as the person and the agent see it. */
  name: string;
  /** Its name in .oms/references/. */
  file: string;
  bytes: number;
  seconds: number;
  width: number;
  height: number;
  fps: number;
  audio: boolean;
  /** Bounded text observations, discarded with this reference. Never interpreted as project code. */
  notes?: { revision: number; observations: string };
  /** Where one shot cuts to the next, in seconds, found once when it was added. */
  cuts: number[];
  /** The reference's time at the film's start, for comparing them. */
  offset: number;
  /** Its file has gone from the project. */
  missing?: boolean;
}
/** What a reference video may be: the containers Chromium plays. */
export const REFERENCE_EXTENSIONS = ['mp4', 'mov', 'webm', 'm4v'];
/** Whether a file's name is a supported video. */
export const isReferenceVideo = (name: string): boolean => REFERENCE_EXTENSIONS.includes(name.slice(name.lastIndexOf('.') + 1).toLowerCase());
/** A reference carried by ID, independent of its original location. */
export const referenceVideo = (video: ReferenceVideo): Reference => ({
  kind: 'reference',
  label: video.name,
  path: video.id,
  detail: `Reference (${video.kind ?? 'clip'}): ${video.name}${!video.kind || video.kind === 'clip' ? `, ${Math.round(video.seconds * 10) / 10} s, ${video.width}×${video.height}` : ''}. Study by default; use_reference only when the request calls for the original material.`,
});
export interface ReferenceList {
  /** The reference the Reference view shows; absent, the last added. */
  shown?: string;
  references: ReferenceVideo[];
}
export interface Asset {
  path: string;
  name: string;
  kind: 'image' | 'font' | 'audio' | 'clip';
  bytes: number;
  /** File creation time in milliseconds, for the recent-assets sort. */
  importedAt?: number;
  /** Whether the film's code names it. */
  used?: boolean;
}

/** Each scene's frames for the timeline, by scene id, as data URLs, evenly through the scene. */
export type SceneStills = Record<string, string[]>;

/** The folder in which new films and playbook copies are created. */
export interface WorkspaceSettings {
  path: string;
}

/** A snapshot of the composer's input, including the preview revision for frame-bound material. */
export interface MessageDraft {
  text: string;
  marks: Mark[];
  refs: Reference[];
  version: number;
  skills: string[];
  task?: { key: string; version?: string };
  literal?: boolean;
}
export interface QueuedMessage extends MessageDraft { id: string; staleFrame?: boolean }
export type QueuePause = 'manual' | 'restart' | 'failed' | 'stopped' | 'agent' | 'waiting' | 'changed';
export interface MessageQueueState {
  items: QueuedMessage[];
  paused?: QueuePause;
  active?: QueuedMessage;
  error?: string;
  canSteer: boolean;
}
export function canAppendMessage(item: MessageDraft, held: string[]) {
  return !item.task && !item.marks.length && !item.refs.length && item.skills.length === held.length && item.skills.every((name, i) => name === held[i]);
}
export type QueueAction =
  | { type: 'sendNow'; id: string; mode: 'send' | 'steer' | 'interrupt' }
  | { type: 'add' | 'interrupt'; message: MessageDraft }
  | { type: 'edit'; id: string; text: string }
  | { type: 'remove' | 'first'; id: string }
  | { type: 'move'; id: string; index: number }
  | { type: 'pause'; id?: string }
  | { type: 'resume'; onlyManual?: boolean };

/** A task in this app run, including one whose editor was closed to the background. */
export interface ProjectTask {
  project: Project;
  kind: 'agent' | 'export' | 'voice' | 'work';
  status: 'idle' | 'running' | 'waiting' | 'done' | 'failed' | 'stopped';
  title: string;
  activity: string;
  startedAt: number;
  updatedAt: number;
  progress?: number;
  background: boolean;
  /** Result delivered to a new editor after the previous one finished in the background. */
  restored?: boolean;
}

/** A project in the person's library, as Home shows it. */
export interface LibraryProject extends Project {
  /** When the Studio last opened it, in ms since the epoch. */
  lastOpened: number;
  /** When its film.tsx last changed, in ms since the epoch; 0 without a film. */
  modified: number;
  /** Its folder is gone: it can be located again or taken off the library. */
  missing: boolean;
  /** A still of its film (a JPEG data URL), from its `.oms/cover.jpg`. */
  cover?: string;
  /** The playbook it was made from, from its `.oms/playbook.json`. */
  origin?: ProjectOrigin;
}

/** App-wide preferences, kept in settings.json and applied to every window. */
export interface StudioPreferences {
  /** Home has walked the person through the first run. */
  onboardingComplete?: boolean;
  /** The person has been told that closing the main window keeps tasks running. */
  backgroundNoticeSeen?: boolean;
  editorBackgroundNoticeSeen?: boolean;
  checkUpdatesAutomatically?: boolean;
  /** Anonymous usage statistics (ADR 0025): shared unless the person turned them off. */
  shareUsageStatistics?: boolean;
  theme: 'system' | 'light' | 'dark';
  language: 'system' | 'en' | 'zh-CN';
  /** The microphone takes are recorded from (the browser's device id; none: the system's default) and its room's floor. */
  microphone?: Microphone;
}

export interface Microphone {
  device?: string;
  /** The room's noise floor where it was last measured, in dBFS: what denoising takes for noise. */
  floor?: number;
}

/** What five seconds of a room's silence told: its floor in dBFS, and what to do about it. */
export interface RoomMeasure {
  floor: number;
  warnings: string[];
}

/** Launch at login: only installed Windows and macOS builds support it. */
export interface SystemStartup {
  supported: boolean;
  enabled: boolean;
}

export interface StudioUpdate {
  installed: string;
  status: 'idle' | 'checking' | 'checked' | 'error' | 'downloading' | 'ready' | 'installing' | 'download-error';
  available: string | null;
  dismissed: string | null;
}

export interface StudioApi {
  updateStatus(): Promise<StudioUpdate>;
  checkForUpdates(): Promise<void>;
  installUpdate(): Promise<string | null>;
  openUpdateDownload(): Promise<void>;
  dismissUpdate(version: string): Promise<void>;
  onUpdateChanged(listener: (state: StudioUpdate) => void): () => void;
  /** Every project the person has opened, most recent first, missing folders included. */
  projectLibrary(): Promise<LibraryProject[]>;
  /**
   * Takes a project off the library, shows its folder, asks where a missing one went, renames its folder (`name`), or
   * copies it beside itself as a new project, which opens; files are never removed.
   */
  libraryAction(path: string, action: 'remove' | 'locate' | 'show' | 'rename' | 'duplicate', name?: string): Promise<void>;
  /** Fails unless the workspace folder exists, or can be made, and takes a new file. */
  validateWorkspace(): Promise<void>;
  onPreferencesChanged(listener: () => void): () => void;
  preferences(): Promise<StudioPreferences>;
  savePreferences(input: Partial<StudioPreferences>): Promise<StudioPreferences>;
  systemStartup(): Promise<SystemStartup>;
  setSystemStartup(enabled: boolean): Promise<SystemStartup>;
  /** Opens the app's fixed local diagnostics folder. */
  showLogs(): Promise<void>;
  workspace(): Promise<WorkspaceSettings>;
  /** Chooses and saves a workspace through the native folder picker; null on cancel. */
  chooseWorkspace(): Promise<WorkspaceSettings | null>;
  /** Bring the single Home window forward, optionally opening a settings section. */
  showHome(settings?: SettingsTarget): Promise<void>;
  onShowSettings(listener: (target: SettingsTarget) => void): () => void;
  currentProject(): Promise<Project | null>;
  /** Makes the open film's title `title` in its film.md, or leaves it untitled for an empty one; the project as it now is. */
  setTitle(title: string): Promise<Project>;
  /**
   * Answers an agent's title card: use a title (one it proposed, or the person's edit of it), or keep the film's title.
   * The agent is told with the person's next message.
   */
  answerTitle(id: string, answer: { use: string } | 'keep'): Promise<void>;
  /** The open project changed what the Studio shows of it (its title). */
  onProject(listener: (project: Project) => void): () => void;
  tasks(): Promise<ProjectTask[]>;
  onSettingsChanged(listener: (external: boolean) => void): () => void;
  onTasks(listener: (tasks: ProjectTask[]) => void): () => void;
  /**
   * False when this surface goes out of sight or behind another Studio window (detached, covered, hidden, minimised, or
   * another Studio window focused): everything it plays stops. True when Home is shown again. Background tasks go on.
   */
  onViewVisibility(listener: (visible: boolean) => void): () => void;
  /** Opens or focuses the project of a task reported by the main process. */
  openTask(path: string): Promise<void>;
  /** The built-in playbooks, then My playbooks, the latest updated first (playbooks.ts). */
  playbooks(): Promise<PlaybookEntry[]>;
  /** Makes a new project from a playbook in the workspace and opens it. */
  newFromPlaybook(source: PlaybookSource): Promise<void>;
  /** The playbook the open project was made from, if any. */
  playbookStatus(): Promise<PlaybookStatus | null>;
  /**
   * Saves the film as a new playbook from a draft the agent made (`id`, its card in the conversation), as the person
   * left it on the panel; `stay` keeps a film made from another playbook with that one. Answers the playbook, and the
   * media its code names that it does not keep: what a new film replaces first.
   */
  savePlaybookDraft(id: string, draft: PlaybookDraft, stay: boolean): Promise<{ playbook: Playbook; left: string[]; unmet: string[] }>;
  /** What taking this film's form would change in its playbook's files; null where nothing would. */
  formChanges(): Promise<FormChanges | null>;
  /** Makes this film's form its playbook's files once the person, shown the changes, says yes; null where they do not. */
  takeForm(): Promise<Playbook | null>;
  /**
   * Makes the open project's cover its playbook's.
   */
  coverPlaybook(): Promise<Playbook>;
  /** Imports a playbook file (.omp) the person picks into My playbooks, after warning them what a playbook can do. */
  importPlaybook(): Promise<Playbook | null>;
  /** What sharing one of My playbooks would leave out or take in, for the person to choose (ShareInfo). */
  shareInfo(folder: string): Promise<ShareInfo>;
  /** Packs one of My playbooks into a playbook file (.omp) where the person chooses, as they chose; its path, or null if they did not. */
  sharePlaybook(folder: string, choice: ShareChoice): Promise<string | null>;
  /** A playbook's PLAYBOOK.md and files; one of My playbooks compared with kept version `against`, else its last. */
  playbookTexts(source: PlaybookSource, against?: number): Promise<PlaybookTexts>;
  /** Sets one of its films, by its path, as the example of one of My playbooks. */
  setPlaybookExample(folder: string, film: string): Promise<Playbook>;
  /** Takes one of My playbooks back to a version it keeps, once the person says yes; null where they do not. */
  revertPlaybook(folder: string, version: number): Promise<Playbook | null>;
  /** Adds, changes (`was` and `now`) or removes (`now` null) a House rule of the open film's playbook. */
  editPlaybookRule(was: string | null, now: string | null): Promise<PlaybookStatus | null>;
  /** The open film's playbook's Checklist, with the agent's last check of each item. */
  filmChecklist(): Promise<ChecklistItem[]>;
  /**
   * Builds a selected library film from this playbook or its example: the film set as its example, else the newest whole
   * film made from it, else its own files (exampleSource). A selected film never falls back to a different one.
   */
  playbookExample(source: PlaybookSource, film?: string): Promise<PlaybookExample>;
  /** Sets the cover of one of My playbooks; null when the person did not pick a picture. Home only. */
  setPlaybookCover(folder: string, from: CoverSource): Promise<Playbook | null>;
  /**
   * Takes back a rule an agent added to the House rules of one of My playbooks (an approval's `undo`): removes that line
   * if it is still there. Whether it was.
   */
  undoRule(folder: string, rule: string): Promise<boolean>;
  /** Writes a chapter of the PLAYBOOK.md of one of My playbooks that is the person's: House rules, or any of their own playbook. */
  writePlaybookMdChapter(folder: string, heading: string, text: string): Promise<PlaybookTexts>;
  /** Promotes or dismisses a new lesson in the PLAYBOOK.md of one of My playbooks. */
  decideLesson(folder: string, lesson: string, decision: LessonDecision): Promise<PlaybookTexts>;
  /** Read the catalogue, retry immediately (true), or await its pending refresh ('wait'). */
  playbookCatalog(retry?: boolean | 'wait'): Promise<{ entries: PlaybookEntry[]; error?: string; refreshing?: boolean }>;
  /** Downloads a catalog playbook into My playbooks, checked against the catalog's size and digest. */
  downloadPlaybook(id: string): Promise<Playbook>;
  /** Updates one of My playbooks to the newer version its source offers, once the person agrees to what it replaces. */
  updatePlaybookFrom(folder: string): Promise<Playbook | null>;
  projectAssets(): Promise<Asset[]>;
  onMediaImport(listener: (event: MediaImportEvent) => void): () => void;
  respondMediaImport(id: string, choices: MediaChoice[]): Promise<void>;
  /** Pick files or take a native drop. `taken` gives the actual project paths in input order. */
  importAssets(files?: File[]): Promise<{ assets: Asset[]; taken: string[] }>;
  /** The open project's files for the code view: everything but its dot folders and node_modules, then the managed .oms/jobs/. */
  projectFiles(): Promise<ProjectFile[]>;
  /** A text file of the open project, as it is on disk now. */
  readProjectFile(path: string): Promise<string>;
  /** Opens a file of the open project in the program the system opens it with; refuses with why when none does. */
  openProjectFile(path: string): Promise<void>;
  /** Shows a file of the open project in the system's file manager. */
  showProjectFile(path: string): Promise<void>;
  /** Original inputs kept separately from the film's media. */
  references(): Promise<ReferenceList>;
  pasteReference(): Promise<ReferenceList & { taken: string[] }>;
  /** Picks input files and takes them into the project's references; resolves with the list as it now is. */
  addReferences(): Promise<ReferenceList & { taken: string[] }>;
  /** The preload reads paths only from actual dropped files. */
  addDroppedReferences(files: File[]): Promise<ReferenceList & { taken: string[] }>;
  /** Moves every reference's file to the system's trash. */
  removeReferences(): Promise<ReferenceList>;
  /** Moves one reference's file to the system's trash. */
  removeReference(id: string): Promise<ReferenceList>;
  /** Shows a reference in the Reference view. */
  showReference(id: string): Promise<ReferenceList>;
  /** Sets a reference's time at the film's start. */
  setReferenceOffset(id: string, seconds: number): Promise<ReferenceList>;
  /** A reference's sound as the timeline draws it: its length and 50 peaks a second; none when it has no sound. */
  referencePeaks(id: string): Promise<{ seconds: number; peaks: number[] }>;
  /** Renames an asset the video does not use, keeping its extension; resolves with the assets as they now are. */
  renameAsset(path: string, name: string): Promise<Asset[]>;
  /** Moves unused assets to the system's trash; resolves with the assets as they now are. */
  trashAsset(path: string | string[]): Promise<Asset[]>;
  reviewFilm(recheck?: boolean): Promise<FilmReview>;
  history(): Promise<Checkpoint[]>;
  previewHistory(id: string): Promise<HistoryPreview>;
  closeHistoryPreview(): Promise<void>;
  restoreCheckpoint(id: string): Promise<void>;
  /**
   * Takes back the agent's last turn: its files as they were before it (its History entry, which must be the latest)
   * and the conversation as it was before the person's message, whose words come back to put in the composer.
   */
  undoTurn(checkpoint: string): Promise<{ text: string }>;
  /**
   * Asks for a project the person already has and opens it: a folder (on Windows and Linux, picked by its film.tsx),
   * opened where it is, or a film file (.oms), taken into a new folder in the workspace. Cancellation leaves the caller unchanged.
   */
  openProject(): Promise<void>;
  /**
   * Creates a fresh film folder in the configured workspace and opens it. With a brief (what the person wants to make,
   * in their words), the folder is named from it and the brief waits for the new editor (`takeBrief`); with an agent
   * (the one picked under Home's prompt), the project talks to it from its first message. `files` (absolute paths the
   * person chose with chooseFiles or dropped, at most BRIEF_FILES) and pasted PNG images become references and
   * go with the brief.
   */
  createProject(brief?: string, agent?: AgentKind, files?: (string | Uint8Array)[]): Promise<void>;
  /** The brief this editor's project was created with, and the files imported with it, once: a second call answers null. */
  takeBrief(): Promise<{ text: string; references: ReferenceVideo[] } | null>;
  /** Asks for videos, images, fonts and sounds to go with a brief on Home: their paths and names, none when the person cancels. */
  chooseFiles(): Promise<{ path: string; name: string }[]>;
  /** The paths on this computer of files dropped or pasted into a page, for those that have one (a screenshot has none). */
  pathsOf(files: File[]): string[];
  /** Opens a folder from the library; any other path is refused. */
  openRecent(path: string): Promise<void>;
  /** Starts a film in the open project, which holds none yet. */
  startFilm(): Promise<Project>;

  /** The open project's latest build, or null before the first. */
  lastBuild(): Promise<BuildResult | null>;
  /** Calls `listener` after every build of the open project; returns the unsubscribe. */
  onBuild(listener: (result: BuildResult) => void): () => void;
  /**
   * The scenes' frames of build `version` for the timeline, made once and kept in the project's `.oms/thumbs/`;
   * null when that build is no longer the open project's latest good one.
   */
  sceneStills(version: number): Promise<SceneStills | null>;
  /**
   * A <Sound>'s file for the timeline: its length in seconds and its peaks, 50 a second from 0 to 1. `src` is the
   * sound's as the film gives it; only a file in the open project is read.
   */
  soundPeaks(src: string): Promise<{ seconds: number; peaks: number[] }>;

  /** The motions the open project holds. */
  projectMotions(): Promise<ProjectMotion[]>;
  /** The catalogue's motions that contain every word ('' for all). */
  searchMotions(words: string, retry?: boolean | 'wait'): Promise<{ entries: CatalogueMotion[]; error?: string; refreshing?: boolean }>;
  /** Takes a motion from the catalogue into the open project. */
  useMotion(id: string): Promise<ProjectMotion>;
  /** Takes a motion from motionhub out of the open project, when the film no longer uses it. */
  removeMotion(id: string): Promise<void>;
  /** What a motion the open project holds says and has. */
  motionDetail(id: string): Promise<MotionDetail>;
  motionReel(id: string): Promise<string | null>;

  /** The model providers and which one is active. */
  providers(retry?: boolean | 'wait'): Promise<Providers>;
  /**
   * The open project's agent and the coding agents this machine has: as last checked, at once, checked again behind it
   * (`onSettingsChanged` tells of a change); `fresh` waits for a check made now, as the person's Check again does.
   */
  agents(fresh?: boolean): Promise<Agents>;
  /** Reply to a live question or cancel it with null. */
  answerInterview(id: string, answers: string[][] | null): Promise<void>;
  /** Answers what the project's outside agent asked leave to do. */
  answerApproval(id: string, answer: ApprovalAnswer): Promise<void>;
  /**
   * Signs the person in to their own coding agent, through the agent itself: their browser opens the vendor's sign-in,
   * and the promise settles when the agent says it is done. The Studio sees no credential.
   */
  signInAgent(kind: Exclude<AgentKind, 'built-in'>): Promise<Agents>;
  /** Makes the open project talk to this agent from its next message. */
  useAgent(kind: AgentKind): Promise<Agents>;
  grokUsage(): Promise<import('./rate-limit').GrokUsage>;
  /** The models a coding agent offers: Claude Code's aliases, or what Codex's `model/list` names. */
  agentModels(kind: Exclude<AgentKind, 'built-in'>): Promise<AgentModel[]>;
  /** Saves how one coding agent runs; Claude Code starts again with it at the next message. */
  saveAgentSettings<K extends keyof AgentSettings>(kind: K, settings: AgentSettings[K]): Promise<Agents>;
  saveProvider(input: ProviderInput): Promise<Providers>;
  removeProvider(id: string): Promise<Providers>;
  activateProvider(id: string): Promise<Providers>;
  /** Calls the model as the form describes it, once, asking it to call a tool. Uses the stored key when none is typed. */
  testProvider(input: ProviderInput): Promise<ProviderTest>;
  /** The models a service lists itself (`/models`), for one added by its address or on this machine; empty when it lists none. */
  serviceModels(input: ProviderInput): Promise<string[]>;

  previewOfficialSkill(id: string, digest?: string): Promise<string>;
  officialSkills(refresh?: boolean | 'local'): Promise<{ items: OfficialSkill[]; offline: boolean }>;
  changeOfficialSkill(id: string, digest: string | null): Promise<void>;
  skillCommands(): Promise<SkillCommand[]>;
  /**
   * The open project's conversation with the agent, and whether a turn of it runs now: a panel drawn again while one
   * runs (a reload) takes it up there, its open cards still to answer, until the turn's end event.
   */
  conversation(): Promise<{ items: ChatItem[]; running: boolean; suggestion?: string; /** The skills the conversation names, in order (ADR 0065). */ skills: string[] }>;
  /** Sends a message, with the places marked on the picture, to the agent; resolves when its turn ends. */
  /** Sends the person's message with the skills its chips name (ADR 0065). */
  sendMessage(text: string, marks: Mark[], refs: Reference[], version: number, skills: string[], skillId?: string): Promise<{ ok: boolean }>;
  /** Stops the agent's turn. */
  stopAgent(): Promise<void>;
  /**
   * Sends words into the turn that runs, for an agent that takes them mid-turn (Claude Code); false when no such turn
   * runs, and the words should wait for the turn's end.
   */
  steerAgent(text: string): Promise<boolean>;
  messageQueue(): Promise<MessageQueueState>;
  changeQueue(action: QueueAction): Promise<void>;
  onMessageQueue(listener: (state: MessageQueueState) => void): () => void;
  /**
   * Compacts the conversation the project's agent holds, as a turn of its own, between turns: a summary takes the place
   * of its older turns in what the agent reads, and the panel keeps every item. Resolves when that turn ends.
   */
  compactConversation(): Promise<{ ok: boolean }>;
  /** The open project's turns added up, from its usage log (.oms/usage.jsonl). */
  projectUsage(): Promise<UsageTotals>;
  /** Starts the agent afresh: the conversation stays in the panel, marked, and the agent's own session goes. */
  resetConversation(): Promise<void>;
  /** Calls `listener` with what the agent does; returns the unsubscribe. */
  onAgentEvent(listener: (event: AgentEvent) => void): () => void;

  /**
   * Asks where to save, then exports the film as an MP4: its path and where its frames were drawn (on the GPU or not,
   * and WebGL's name for the renderer, ADR 0022), or null when the person cancels.
   */
  /** The desktop dialog chooses MP4 settings; automated exports default to the source. */
  exportFilm(preferences?: import('./export-presets').ExportPreferences): Promise<{ file: string; gpu: boolean; renderer: string } | null>;
  /**
   * Calls `listener` with the running export's progress (its step, what each step took, the frames drawn and the time
   * left), once more with how it ended unless it was cancelled, and with null once it is over, however it ended: a
   * window drawn again while it ran (a reload) learns of its end there, not only from exportFilm's answer.
   */
  onExportProgress(listener: (progress: ExportProgress | null) => void): () => void;

  /** The voice providers set up (ADR 0012), without their keys. */
  voices(): Promise<VoiceView[]>;
  /** The voice providers the Studio speaks through: its voice plugins' manifests, in their order (ADR 0028). */
  voicePlugins(): Promise<Marked<VoiceManifest>[]>;
  /** The plugins the Studio offers, and which are installed (ADR 0029). */
  plugins(): Promise<PluginListing[]>;
  /** Installs a plugin the Studio offers: its files copied and checked; then every window hears of it. */
  installPlugin(kind: PluginListing['kind'], id: string): Promise<PluginListing[]>;
  /** Uninstalls a plugin, a voice with its settings and key; a required one is refused. */
  uninstallPlugin(kind: PluginListing['kind'], id: string): Promise<PluginListing[]>;
  /** The person's own skills (ADR 0065), by name, each with why it is broken where it is. */
  skills(): Promise<SkillView[]>;
  /** One of the person's skills, for the panel that edits it. */
  skillText(name: string): Promise<SkillFields>;
  /** Edits an existing skill, renaming its folder when the name changes. */
  saveSkill(previous: string, fields: SkillFields): Promise<SkillView>;
  /** Reads a skill from a folder or a .skill or .zip file the person chooses, to show before installing it; null when they cancel. */
  previewSkill(source: SkillSource): Promise<SkillPreview | SkillChoices | null>;
  /** The skills other agents keep in the home folder, to import one. */
  agentSkills(): Promise<AgentSkill[]>;
  /** Installs the skill the last preview showed; one of its name goes to the trash first. */
  installSkill(id: string): Promise<SkillView>;
  /** Moves one of the person's skills to the system's trash. */
  uninstallSkill(name: string): Promise<SkillView[]>;
  /** Saves a skill an agent drafted (`id`, its card in the conversation), as the person leaves it on the panel. */
  saveSkillDraft(id: string, fields: SkillFields): Promise<SkillView>;
  /** Sets a voice provider up or changes it; a key, when given, replaces the stored one. */
  saveVoice(input: VoiceInput): Promise<VoiceView[]>;
  removeVoice(kind: VoiceKind): Promise<VoiceView[]>;
  /** My voice: the voices the person keeps (settings.json's `myVoices`). */
  myVoices(): Promise<MyVoice[]>;
  /** Keeps a recording or an AI voice in My voice, or changes the note or the default of one kept. */
  saveMyVoice(input: MyVoiceInput): Promise<MyVoice[]>;
  /** Takes a recording or an AI voice (or a clone its provider no longer holds) out of My voice. */
  removeMyVoice(voice: string): Promise<MyVoice[]>;
  /**
   * A film in the person's own voice: `lines` (or all) with no usable take said by the clone `clone` (else the film's
   * fill or My voice's default clone), which becomes the film's fill; a line recorded is never filled over.
   */
  fillLines(lines: string[] | 'all', clone?: string): Promise<VoicedFilm>;
  /** The clone that last filled the open film's lines (`.oms/voice.json`'s fill), offered first to fill again. */
  fillClone(): Promise<string | null>;
  /** The samples clones are made from, newest first. */
  voiceSamples(): Promise<VoiceSample[]>;
  /** A sample recorded in Settings kept in userData/my-voice/, refused when too short, long, quiet or clipped. */
  recordSample(audio: Uint8Array, type: string): Promise<VoiceSample>;
  /** A sample chosen in a dialog, checked and kept as a recorded one; null when cancelled. */
  importSample(): Promise<VoiceSample | null>;
  /** A sample as a data URL, to hear. */
  sampleAudio(hash: string): Promise<string>;
  /** A copy of a sample saved where the person chooses; false when cancelled. */
  saveSampleCopy(hash: string): Promise<boolean>;
  /** A sample deleted; refused while a clone was made from it unless `confirmed`. */
  removeSample(hash: string, confirmed: boolean): Promise<VoiceSample[]>;
  /** A voice cloned at the person's provider from a sample, after their consent; it joins My voice. */
  cloneVoice(input: CloneInput): Promise<MyVoice[]>;
  /** A clone deleted at its provider and taken out of My voice. */
  forgetClone(voice: string): Promise<MyVoice[]>;
  /** Every clone forgotten at its provider and every sample deleted; the clones that could not be, each with why. */
  forgetMyVoice(): Promise<{ failed: { voice: string; reason: string }[] }>;
  /** The voices a provider offers: the one the form describes (its key typed, or the stored one). */
  voiceChoices(input: VoiceInput): Promise<VoiceChoice[]>;
  /** A sentence spoken in `voice` through the provider the form describes, as an MP3 data URL to hear. */
  sampleVoice(input: VoiceInput, voice: string, text: string): Promise<string>;
  /** Speaks the open film's lines in its voice into voice/ (only what changed), then builds the film again to time them. */
  voiceFilm(): Promise<VoicedFilm>;
  /**
   * A take of a line of the open film, whose voice is a recording, as the microphone gave it (`type` as MediaRecorder
   * names it): kept, cut to its speech and levelled as the line's clip, then the film built again.
   */
  recordTake(line: string, audio: Uint8Array, type: string): Promise<TakeDone>;
  /**
   * One take of the film's lines read in turn (`marks` says where each was read): kept whole in .oms/takes/, then each
   * line's stretch made its take and its clip as recordTake does.
   */
  recordFilmTake(audio: Uint8Array, type: string, marks: LineMark[]): Promise<FilmTakeDone>;
  /**
   * A recording of the film's lines made elsewhere, chosen in a dialog: kept whole, transcribed by the person's first
   * voice provider that transcribes, matched to the lines, and each line's stretch made its take; null when cancelled.
   */
  importTake(): Promise<RecordedFilm | null>;
  /** A folder of clips one a line, chosen in a dialog, each named by its line's id: each made its line's take; null when cancelled. */
  importClips(): Promise<ClipsDone | null>;
  /** Each line's takes in the open film. */
  takes(): Promise<LineTakes[]>;
  /** The line's clip made from another of its takes. */
  useTake(line: string, hash: string): Promise<TakeDone>;
  /** A take to hear: as recorded, or as its clip (only the chosen one has a clip), as a data URL. */
  takeAudio(line: string, hash: string, version: 'raw' | 'clean'): Promise<string>;
  /** A cut put back into the clip (`restored`), or taken out again; the clip made again. */
  restoreCut(line: string, hash: string, at: number, restored: boolean): Promise<TakeDone | null>;
  /** The take dropped from the line's list (its raw file stays in .oms/takes/); the line's clip from its latest other take, or none. */
  discardTake(line: string, hash: string): Promise<void>;
  /** The raw take shown in the system's file manager. */
  showTake(line: string, hash: string): Promise<void>;
  /** How the film's takes are cleaned; every line's take cut again from its raw file. */
  cleaning(): Promise<Cleaning>;
  setCleaning(cleaning: Partial<Cleaning>): Promise<Cleaning>;
  /** Five seconds of the room's silence from the microphone, measured (the window keeps its floor in the preferences). */
  measureRoom(audio: Uint8Array, type: string): Promise<RoomMeasure>;
  /** The person's MCP servers, without the values of their headers. */
  mcpServers(): Promise<McpServerView[]>;
  onMcpIcon(listener: (value: { endpoint: string; url: string }) => void): () => void;
  /** Adds an MCP server (no id) or changes one; a header's value, when given, replaces the stored one. */
  saveMcpServer(input: McpServerInput | McpCatalogueInput): Promise<McpServerView[]>;
  removeMcpServer(id: string): Promise<McpServerView[]>;
  /** Connects to a saved MCP server now and lists its tools with the choice for each; one that cannot be reached throws why. */
  testMcpServer(id: string): Promise<McpToolView[]>;
  /** Whether each runtime a local MCP server is started through is on this computer, where its vendor installs it. */
  mcpRuntimes(): Promise<Record<McpRuntime, boolean>>;
  /**
   * Signs in to a saved remote MCP server in the browser (ADR 0034) and keeps the sign-in sealed; resolves once the
   * person finished there, and throws if they did not, or another sign-in took its place.
   */
  signInMcpServer(id: string): Promise<McpServerView[]>;
  /** Calls `listener` with the voicing's progress, lines done of all; returns the unsubscribe. */
  onVoiceProgress(listener: (progress: { done: number; of: number }) => void): () => void;
  /** Stops the running export, if any. */
  cancelExport(): Promise<void>;
  /** Asks for an empty (or new) folder, then writes the film there as a Remotion project; the folder, or null when the person cancels. */
  exportRemotion(): Promise<string | null>;
  /**
   * Asks where to save, then writes the project as one film file (.oms, ADR 0019): its path and the folders left out of it
   * that the person may not expect to be (a dot-folder, with its bytes), or null when the person cancels.
   */
  exportFilmFile(): Promise<{ file: string; leftOut: { path: string; bytes: number }[] } | null>;
  /** Shows the last exported file or folder in the system's file manager. */
  showExported(): Promise<void>;
  /** How the open project's browser stands. */
  browserState(): Promise<BrowserState>;
  /** Shows the open project's browser over `rect` of the workspace (its CSS pixels), or hides it (null). */
  showBrowser(rect: { x: number; y: number; width: number; height: number } | null): Promise<void>;
  /** Drives the browser from its head: an address, back, forward, reload, a tab opened, shown or closed, or stopping a take. */
  browse(command: BrowseCommand): Promise<void>;
  /** Calls `listener` whenever the browser's state changes; returns the unsubscribe. */
  onBrowserState(listener: (state: BrowserState) => void): () => void;
  /** Calls `listener` with frames of the take being recorded, as JPEG data URLs, a few a second; returns the unsubscribe. */
  onBrowserFrame(listener: (frame: string) => void): () => void;
}

/** Invoked channels, one per request method of StudioApi. */
export const CHANNELS = {
  updateStatus: 'updates:status',
  checkForUpdates: 'updates:check',
  openUpdateDownload: 'updates:download',
  installUpdate: 'updates:install',
  dismissUpdate: 'updates:dismiss',
  projectLibrary: 'library:list',
  libraryAction: 'library:action',
  validateWorkspace: 'workspace:validate',
  preferences: 'preferences:get',
  savePreferences: 'preferences:save',
  systemStartup: 'startup:get',
  setSystemStartup: 'startup:set',
  showLogs: 'app:show-logs',
  workspace: 'workspace:get',
  chooseWorkspace: 'workspace:choose',
  currentProject: 'project:current',
  setTitle: 'project:set-title',
  answerTitle: 'agent:answer-title',
  tasks: 'tasks:list',
  openTask: 'tasks:open',
  showHome: 'app:show-home',
  playbooks: 'playbooks:list',
  newFromPlaybook: 'playbooks:new',
  playbookStatus: 'playbooks:status',
  savePlaybookDraft: 'playbooks:save-draft',
  formChanges: 'playbooks:form-changes',
  takeForm: 'playbooks:take-form',
  coverPlaybook: 'playbooks:cover',
  importPlaybook: 'playbooks:import',
  sharePlaybook: 'playbooks:share',
  playbookTexts: 'playbooks:texts',
  writePlaybookMdChapter: 'playbooks:write-chapter',
  decideLesson: 'playbooks:decide-lesson',
  playbookCatalog: 'playbooks:catalog',
  downloadPlaybook: 'playbooks:download',
  updatePlaybookFrom: 'playbooks:update-from',
  playbookExample: 'playbooks:example',
  shareInfo: 'playbooks:share-info',
  setPlaybookExample: 'playbooks:set-example',
  revertPlaybook: 'playbooks:revert',
  editPlaybookRule: 'playbooks:edit-rule',
  filmChecklist: 'playbooks:checklist',
  setPlaybookCover: 'playbooks:set-cover',
  undoRule: 'playbooks:undo-rule',
  projectAssets: 'assets:list',
  importAssets: 'assets:import',
  respondMediaImport: 'assets:respond-import',
  references: 'references:list',
  addReferences: 'references:add',
  addDroppedReferences: 'references:add-dropped',
  removeReferences: 'references:remove-all',
  removeReference: 'references:remove',
  showReference: 'references:show',
  setReferenceOffset: 'references:offset',
  referencePeaks: 'references:peaks',
  projectFiles: 'files:list',
  readProjectFile: 'files:read',
  openProjectFile: 'files:open',
  showProjectFile: 'files:show',
  pasteReference: 'references:paste',
  renameAsset: 'assets:rename',
  trashAsset: 'assets:trash',
  reviewFilm: 'film:review',
  history: 'project:history',
  previewHistory: 'project:preview-history',
  closeHistoryPreview: 'project:close-history-preview',
  restoreCheckpoint: 'project:restore',
  undoTurn: 'agent:undo-turn',
  openProject: 'project:open',
  createProject: 'project:create',
  chooseFiles: 'project:choose-files',
  takeBrief: 'project:take-brief',
  openRecent: 'project:open-recent',
  startFilm: 'project:start-film',
  lastBuild: 'film:last-build',
  sceneStills: 'film:scene-stills',
  soundPeaks: 'film:sound-peaks',
  voices: 'voices:list',
  voicePlugins: 'voices:plugins',
  plugins: 'plugins:list',
  installPlugin: 'plugins:install',
  uninstallPlugin: 'plugins:uninstall',
  skills: 'skills:list',
  skillText: 'skills:text',
  saveSkill: 'skills:save',
  previewSkill: 'skills:preview',
  agentSkills: 'skills:agents',
  installSkill: 'skills:install',
  uninstallSkill: 'skills:uninstall',
  saveSkillDraft: 'skills:save-draft',
  saveVoice: 'voices:save',
  removeVoice: 'voices:remove',
  myVoices: 'my-voice:list',
  saveMyVoice: 'my-voice:save',
  removeMyVoice: 'my-voice:remove',
  fillLines: 'voice:fill-lines',
  fillClone: 'voice:fill-clone',
  voiceSamples: 'my-voice:samples',
  recordSample: 'my-voice:record-sample',
  importSample: 'my-voice:import-sample',
  sampleAudio: 'my-voice:sample-audio',
  saveSampleCopy: 'my-voice:save-sample-copy',
  removeSample: 'my-voice:remove-sample',
  cloneVoice: 'my-voice:clone',
  forgetClone: 'my-voice:forget-clone',
  forgetMyVoice: 'my-voice:forget-all',
  voiceChoices: 'voices:choices',
  sampleVoice: 'voices:sample',
  voiceFilm: 'film:voice',
  recordTake: 'film:record-take',
  measureRoom: 'microphone:measure-room',
  takes: 'film:takes',
  recordFilmTake: 'film:record-film-take',
  importTake: 'film:import-take',
  importClips: 'film:import-clips',
  useTake: 'film:use-take',
  takeAudio: 'film:take-audio',
  restoreCut: 'film:restore-cut',
  discardTake: 'film:discard-take',
  showTake: 'film:show-take',
  cleaning: 'film:cleaning',
  setCleaning: 'film:set-cleaning',
  mcpServers: 'mcp:list',
  saveMcpServer: 'mcp:save',
  removeMcpServer: 'mcp:remove',
  testMcpServer: 'mcp:test',
  mcpRuntimes: 'mcp:runtimes',
  signInMcpServer: 'mcp:sign-in',
  projectMotions: 'motions:project',
  searchMotions: 'motions:search',
  useMotion: 'motions:use',
  removeMotion: 'motions:remove',
  motionDetail: 'motions:detail',
  motionReel: 'motions:reel',
  providers: 'providers:list',
  agents: 'agent:agents',
  useAgent: 'agent:use',
  grokUsage: 'agent:grok-usage',
  agentModels: 'agent:models',
  saveAgentSettings: 'agent:save-settings',
  answerInterview: 'agent:answer-interview',
  answerApproval: 'agent:answer-approval',
  signInAgent: 'agent:sign-in',
  saveProvider: 'providers:save',
  removeProvider: 'providers:remove',
  activateProvider: 'providers:activate',
  testProvider: 'providers:test',
  serviceModels: 'providers:models',
  conversation: 'agent:conversation',
  previewOfficialSkill: 'skills:preview-official',
  officialSkills: 'skills:official',
  changeOfficialSkill: 'skills:change-official',
  skillCommands: 'agent:skills',
  sendMessage: 'agent:send',
  stopAgent: 'agent:stop',
  steerAgent: 'agent:steer',
  messageQueue: 'agent:queue',
  changeQueue: 'agent:queue-change',
  compactConversation: 'agent:compact',
  resetConversation: 'agent:reset',
  projectUsage: 'agent:usage',
  exportFilm: 'film:export',
  cancelExport: 'film:cancel-export',
  exportRemotion: 'film:export-remotion',
  exportFilmFile: 'film:export-file',
  showExported: 'film:show-exported',
  browserState: 'browser:state',
  showBrowser: 'browser:show',
  browse: 'browser:browse',
} as const;

/** Events the main process sends. */
export const EVENTS = {
  messageQueue: 'agent:queue-state',
  update: 'updates:changed',
  viewVisibility: 'view:visibility',
  mcpIcon: 'mcp:icon',
  showSettings: 'home:settings',
  tasks: 'tasks:changed',
  project: 'project:changed',
  build: 'film:built',
  exportProgress: 'film:export-progress',
  mediaImport: 'assets:import-progress',
  voiceProgress: 'film:voice-progress',
  agent: 'agent:event',
  preferences: 'preferences:changed',
  settings: 'settings:changed',
  browser: 'browser:changed',
  browserFrame: 'browser:frame',
} as const;
