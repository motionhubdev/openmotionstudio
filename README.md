<div align="center">

<a href="https://openmotion.studio/"><img src="apps/desktop/resources/icon.svg" width="88" height="88" alt="OpenMotionStudio" /></a>

# OpenMotionStudio

**You have the eye. Now you have the hands.**

An open-source desktop studio for making motion video with an AI agent.<br />
Describe the film, point at what to change on the picture, and export an MP4.

[![Release](https://img.shields.io/github/v/release/motionhubdev/openmotionstudio?color=EE6348&label=release)](https://github.com/motionhubdev/openmotionstudio/releases/latest)
[![Build](https://img.shields.io/github/actions/workflow/status/motionhubdev/openmotionstudio/build.yml?branch=main&label=build)](https://github.com/motionhubdev/openmotionstudio/actions/workflows/build.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0-8A3021)](LICENSE)
![Platforms](https://img.shields.io/badge/macOS%20%C2%B7%20Windows%20%C2%B7%20Linux-desktop-555)

[**Download**](https://openmotion.studio/#get) ·
[Website](https://openmotion.studio/) ·
[Examples](https://openmotion.studio/examples) ·
[Documentation](docs/README.md) ·
[Changelog](CHANGELOG.md)

<br />

<a href="https://openmotion.studio/examples/launch-film"><img src="https://openmotion.studio/media/workspace-tour.webp" width="900" alt="The OpenMotionStudio workspace: the agent's conversation on the left, the film playing in the middle, its outline on the right and the timeline below" /></a>

</div>

## How it works

1. **Pick a look.** Start from a motion on [motionhub.dev](https://motionhub.dev): a designer's rules, type, colour and
   components, which the agent draws with. Or start from nothing.
2. **Say what you want.** An agent on the model you choose writes the film, plays it and checks its own frames.
3. **Point at the picture.** Pick an element or draw a region on a frame, say what should change, and the change lands
   as one edit. Open **Versions** from the project menu to restore source files to before an agent edit.
4. **Export an MP4.** The Studio checks the film automatically. Open **Checks** beside **Export** to inspect issues
   or ask the agent for a fix. Export reuses the current check. Keep the film's size and frame rate or change them
   for this MP4. Choose quality, encoding, sound and subtitles, then check the estimated size before saving.
   The Studio remembers your [export settings](docs/tech/creator-workflow.md#check-and-export) without changing the film.

**More edits in mind?** While the agent works, press **Enter** to queue each request. You can edit or reorder them
before they run. To correct the current task instead, choose **Add to this turn** where supported, or stop it and send
a new request first. Stopping keeps edits already made. [How the queue works](docs/tech/creator-workflow.md#sending-while-the-agent-works)

**Working on several films?** Each project opens in its own editor. Choose it again in **Home → My projects**
to bring that window forward. You can close an editor while a task runs and come back from Home to check progress
or answer a question. Closing Home hides it; launch the Studio again or use the system tray to bring it back.
**Quit** ends background work. Unsent requests stay on this computer and wait for you to resume after a restart.

## Start from a look

<table>
  <tr>
    <td align="center" width="33%">
      <a href="https://motionhub.dev/@motionhub/clay-world/"><img src="https://motionhub.dev/m/@motionhub/clay-world/poster.jpg" alt="Clay World on MotionHub" /></a>
      <br /><sub><b>Clay World</b> · 3D clay</sub>
    </td>
    <td align="center" width="33%">
      <a href="https://motionhub.dev/@motionhub/pixel-quest/"><img src="https://motionhub.dev/m/@motionhub/pixel-quest/poster.jpg" alt="Pixel Quest on MotionHub" /></a>
      <br /><sub><b>Pixel Quest</b> · pixel</sub>
    </td>
    <td align="center" width="33%">
      <a href="https://motionhub.dev/@motionhub/ink-scroll/"><img src="https://motionhub.dev/m/@motionhub/ink-scroll/poster.jpg" alt="Ink Scroll on MotionHub" /></a>
      <br /><sub><b>Ink Scroll</b> · ink</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="33%">
      <a href="https://motionhub.dev/@motionhub/stage-light/"><img src="https://motionhub.dev/m/@motionhub/stage-light/poster.jpg" alt="Stage Light on MotionHub" /></a>
      <br /><sub><b>Stage Light</b> · product</sub>
    </td>
    <td align="center" width="33%">
      <a href="https://motionhub.dev/@motionhub/riso-pop/"><img src="https://motionhub.dev/m/@motionhub/riso-pop/poster.jpg" alt="Riso Pop on MotionHub" /></a>
      <br /><sub><b>Riso Pop</b> · print</sub>
    </td>
  </tr>
</table>

<sub>Looks by SuoSi on <a href="https://motionhub.dev">MotionHub</a>, ready to use in the Studio.</sub>

## Yours

No account, no credits, no server of ours between you and your film.

|                      |                                                                                                    |
| -------------------- | -------------------------------------------------------------------------------------------------- |
| **Directed by**      | You                                                                                                |
| **Animated by**      | An agent on the model you choose: Anthropic, OpenAI-compatible, a local model, or the coding agent you already use (Claude Code, Codex, Kimi Code, Antigravity CLI, Gemini CLI, Grok CLI, [DeepSeek Harness Desktop](docs/tech/agent-harness.md#deepseek-harness-desktop) on Windows or macOS) |
| **Looks by**         | Designers on [MotionHub](https://motionhub.dev)                                                    |
| **Footage**          | Yours, including clips you generated elsewhere                                                     |
| **Voice**            | The voice provider you pick, with captions timed to every line                                     |
| **Filed in**         | A folder on your disk                                                                              |
| **Keys kept in**     | Your system's keychain                                                                             |
| **Engine & export**  | Included. Nothing else to install                                                                  |
| **Licence**          | Apache-2.0                                                                                         |

## For developers

A film is `film.tsx`: scenes, layers and media drawn over time with `@motionhub/runtime`, which the Studio plays and
exports itself. Read [positioning](docs/prd/positioning.md) and [the architecture](docs/tech/architecture.md) first; the
decisions are in [`docs/adr/`](docs/adr/).

```bash
corepack enable
pnpm install
pnpm dev
```

Use the Node version in `.nvmrc`. Before a push, run the gate CI runs on all three platforms:
`pnpm typecheck && pnpm test && pnpm build`.

## License

Licensed under the [Apache License 2.0](LICENSE). Windows releases are signed under our
[code signing policy](docs/ops/code-signing.md): free code signing provided by SignPath.io, certificate by SignPath Foundation.

## Make films with Claude Code or Codex

[Browse the four skills](skills/README.md) for authoring, video breakdown, reference-based creation and motion extraction.

```sh
npx skills add motionhubdev/openmotionstudio --list
npx skills add motionhubdev/openmotionstudio --skill oms-video-breakdown
```

`oms` and its skill let an agent in your terminal, or on a server, make a film end to end: write it, check it, capture frames and render an MP4 with your own ffmpeg. The folder opens in the Studio as it is, if you want to refine it there. [Installation and commands](apps/cli/README.md)
