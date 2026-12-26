// The interface's two languages: English is the source and the key, Chinese is looked up in translations.ts. Only
// the Studio's own messages are translated; a value filled into a message is never translated or re-read.

import { zh } from './translations';
import type { ProjectTask } from './api';

/** The tray and every status ring show the same safe labels, never raw task output. */
export function taskDescription(task: ProjectTask, t: (key: string) => string): string {
  const { status, kind, progress, activity } = task;
  if (status === 'waiting' && ['Needs your approval', 'Needs your answer', 'Open the editor to continue browsing'].includes(activity)) {
    return t(activity);
  }
  const label = {
    idle: 'Editing', running: kind === 'export' ? 'Exporting' : kind === 'voice' ? 'Generating narration' : 'Working',
    waiting: 'Needs you', done: 'Completed', failed: 'Failed', stopped: 'Stopped',
  }[status];
  return t(label) + (status === 'running' && progress !== undefined ? ' ' + Math.round(progress * 100) + '%' : '');
}

export type MessageValues = Record<string, unknown>;
/** Substitute only the message template, never recursively inspect interpolated content. */
export function translate(text: string, chinese: boolean, values?: MessageValues): string {
  const message = chinese ? zh[text] ?? text : text;
  return values ? message.replace(/\{(\w+)\}/g, (match, key: string) => Object.hasOwn(values, key) ? String(values[key]) : match) : message;
}

// Only application-generated messages use these patterns. User/model prose never enters this path.
const systemTemplates = [
  "{0} changed outside the agent. Keep a copy of your edits before restoring.",
  "History's copy of {0} is missing or damaged. Project files have not been changed.",
  "Could not resolve \"{0}\"",
  "{0} is very quiet ({1} LUFS): raise its volume, or it is barely heard.",
  "{0} peaks at {1} dB, so it is clipped: lower its volume, or use a file mixed with room above it.",
  "{0} is black at {1} of the whole clip. Where the film shows those stretches, trim past them.",
  "{0} stands still at {1} of the whole clip. Where the film shows those stretches, trim them, or move the frame over them.",
  "{0} ({1}×{2}) is drawn at {3}× its size in {4}, so it looks soft. Use a larger file, or draw it smaller.",
  "<Sound src=\"{0}\">: no such file in the project. A sound's src is a path in the project, as media/music.mp3.",
  // The person's skills (skills.ts, ADR 0065), and a draft's card.
  "This draft was saved already, as {0}.", "{0} could not be reached: {1}", "{0} was not found. A private repository cannot be installed here.", "{0} answered {1}.", "{0} is larger than the Studio reads for a skill.", "{0} holds no SKILL.md.", "There is no skill “{0}” in {1}.", "{0} holds no SKILL.md the Studio can read.", "The front matter of SKILL.md cannot be read at line {0}.", "Its name, {0}, is not its folder's name.", "There is no skill “{0}” in your skills.", "You have a skill named “{0}” already.", "This folder is not a skill: {0}", "The skill “{0}” cannot be read: {1} Remove it to send.",
  'Codex asks for {0}', 'Exported {0}', 'Exported a Remotion project to {0}',
  'Add up to {0} files from your computer.', 'A project holds at most {0} reference videos. Remove one before adding {1}.',
  '{0} is not a video, image, font or sound the Studio takes.', '{0} is not a file.', '{0} is not a sound the Studio can read.',
  '{0} must be a file smaller than 50 MB.', '{0} is larger than 2 GB.', '{0} is not a video the Studio can read.',
  '{0} is longer than 10 minutes: cut the part you want to study first.',
  'A film started from this playbook would not build, so it was not saved:\n{0}',
  'Opening {0}', 'Pressing {0}', 'Keeping {0} from the page', 'Switching to the tab {0}', 'Recording the take {0}',
  'Studying {0}', 'Searching for footage of "{0}"', 'Taking {0} into the project', 'Taking the font {0}',
  'Listing {0}', 'Downloading {0}', 'Cutting {0}–{1} s', 'Looking at {0} s', 'Searching motionhub for "{0}"', 'Taking {0}', 'Reading outside the project: {0}', 'Reading {0}', 'Writing {0}', 'Editing {0}', 'Running {0}', 'Searching for {0}',
  'Voicing {0} of {1} lines', 'Rendering {0} of {1} frames in Blender', 'Layer “{0}” extends beyond the frame. This may be intentional.',
  '{0} needs its key.', '{0} is not set up: add its key in Settings, under Voice.',
  '{0} refused the key: check that it was copied whole and is still valid.', '{0} refused the key. Check it in Settings.',
  'A sample is at least {0} seconds of speech: this is {1}. Read the whole passage.',
  'A sample is at most {0} minutes: this is {1}. Read the passage once, or choose a shorter file.',
  'A sample is at most {0} MB.', 'Name the person whose voice it is, in at most {0} characters.', 'Name the clone, in at most {0} characters.',
  'The sample could not be made an MP3: {0}', "{0} answered without the clone's voice id.", '{0} does not clone a voice here.',
  "The recording's sound could not be read: {0}",
  '{0} no longer holds the clone {1}: it is marked so in My voice. Clone your voice again, or choose another voice.',
  'The clone that fills this film, {0}, is no longer at its provider: choose another in the Voice view, or clone your voice again in Settings, under Voice.',
  "Type {0}'s key to test it.", "Type {0}'s key again for its new address.", '{0} has no key: add one in Settings.',
  'Not an address: {0}', '{0} takes an effort of {1}.', 'There is already a folder named {0} beside this project.',
  'Stopped after {0} model calls. Send a message to let it go on.',
  'Stopped after {0} attempts in a row that failed. Say what to change and send it again.',
  '{0} stopped before its answer was finished. Send the message again.',
  'The files are back as they were. {0} still remembers the turn you undid.',
  'Now talking to {0}.',
  'This film has lessons the template “{0}” does not have yet.',
  '{0} offers no model by that name that reads images and calls tools.',
  "The Studio could not get {0}'s models from openmotion.studio. Check the connection, then try again.",
  'The Studio could not get the playbooks from openmotion.studio: {0} Check the connection, then try again.',
  'The Studio could not get the models from openmotion.studio: {0} Check the connection, then try again.',
  '{0} needs a model that reads images and calls tools: choose one in Settings, under Assistants.',
  '{0} could not say what colour a picture is. The Studio needs a model that reads images.',
  'Install {0}, then check again', 'Update {0} to use it here', 'Run `{0}` in a terminal to sign in',
  '{0} is too old for the Studio. Update it to go on.', '{0} is not installed on this computer.',
  '{0} is not signed in. Run `{1}` in a terminal, then send again.',
  '{0} ended the turn without a word. If its sign-in has lapsed, run `{1}` in a terminal, then send again.',
  '{0} asks to run a command', '{0} asks to reach the web', '{0} asks to use a tool',
  '{0} asks to use {1}', 'The agent asks to use {0}', '{0} may charge your account for this call.', 'Give {0} its key.', '{0} takes no key.', 'Not a key for {0}.', 'Not a header name: {0}', 'The Studio sets {0} itself.', '{0} is given twice.',
  'Not a value for {0}.', 'Give {0} a value.', 'Give {0} its value again for the new address.', 'The MCP server {0} is turned off in Settings.', 'Waiting for {0}', 'An MCP server keeps choices for up to {0} tools.', 'Not a choice for {0}.',
  'Not a variable name: {0}', 'Give {0} its value again for the new arguments.', '{0} did not start: {1}',
  '{0} asks you to sign in: open Set up and choose Sign in.', 'The sign-in did not finish: {0}', 'Not a sign-in page: {0}',
  'npx is not installed: install Node.js ({0}), then try again.', 'uvx is not installed: install uv ({0}), then try again.',
  "The Studio does not send {0}'s own commands, such as /{1}. Say what you want in words.",
  'The turn stopped at its cap{0}. Raise or remove the cap per turn in Settings, under Assistants, then Claude Code, to go on.',
  '{0} started a new session; it was given the film, the latest request and the plan.',
  'Blender did not open {0}: {1}. Install Blender, or make it the program that opens .blend files.', 'No program opened {0}: {1}',
  'Windows would run {0} instead of opening it, so the Studio does not open it. Show it in its folder and open it from your editor.',
  'Blender is in use by the project {0}',
  "Cycles at {0} samples and {1} on the {2}: a frame may take longer than MCP for Blender's {3} s answer limit, which stops the render. EEVEE, fewer samples or a smaller size keep each frame within it.",
  'Release it to this project? The agent of {0} then cannot use Blender until it is released back. Its scenes stay in Blender as they are.',
  'The take was not transcribed, so its fillers were left in: {0}', 'The raw take {0} is no longer in .oms/takes/: record the line again.',
  'The take could not be cut: {0}',
  'An imported recording is {0}, not {1}.', 'There is no recording at {0}.', '{0} is over {1} MB: import it in parts.',
  'A recording narrates a film whose voice is the person\'s own: give its <Film> voice="recording:me" instead of "{0}".',
  "None of the film's lines was heard in {0}: is it a reading of this film's script?", 'Not heard in the recording: heard “{0}” where it should be.',
  "No clip in {0} is named for a line of the film: name each line's clip by its id, as {1}.mp3.", 'Not a voice a film can write: {0}',
];
const patterns = systemTemplates.map(template => {
  const keys: string[] = [];
  const chunks = template.split(/(\{\d+\})/g).map(part => {
    if (/^\{\d+\}$/.test(part)) { keys.push(part.slice(1, -1)); return '([\\s\\S]*?)'; }
    return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  });
  return { template, keys, regex: new RegExp('^' + chunks.join('') + '$') };
});
export function translateSystem(text: string, chinese: boolean): string {
  if (!chinese) return text;
  if (Object.hasOwn(zh, text)) return zh[text]!;
  for (const { template, keys, regex } of patterns) {
    const match = regex.exec(text);
    if (match) return translate(template, true, Object.fromEntries(keys.map((key, index) => [key, match[index + 1]])));
  }
  return text;
}
