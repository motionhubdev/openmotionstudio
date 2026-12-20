# OpenMotionStudio skills

Each directory here is a complete Agent Skill. Review the files before installing. Run these commands from a project with Node.js 22.12+ and Git. GitHub installs read the published default branch. To try an unpublished checkout, replace `motionhubdev/openmotionstudio` with its absolute directory.

```sh
npx skills add motionhubdev/openmotionstudio --list
npx skills add motionhubdev/openmotionstudio --skill oms
npx skills add motionhubdev/openmotionstudio --skill oms-video-breakdown
npx skills add motionhubdev/openmotionstudio --skill oms-motion-extract
npx skills add motionhubdev/openmotionstudio --skill oms-video-recreate oms
```

Select the destination agent at the prompt or append `-a codex` or `-a claude-code`. Add `-g` for user-wide installation. Start a fresh session if needed. The installer brings instructions and examples. Install the tools for your task separately.

| Package | Studio | Local tools | Example request |
| --- | --- | --- | --- |
| [oms](oms/SKILL.md) | Film, always active | `npm install -g @motionhub/oms`, FFmpeg | Use oms to make a short explainer from these screenshots. |
| [oms-video-breakdown](oms-video-breakdown/SKILL.md) | /video-breakdown | FFmpeg, ffprobe, image input | Use oms-video-breakdown on the first 15 seconds of my local clip. |
| [oms-video-recreate](oms-video-recreate/SKILL.md) | /video-recreate | oms skill and CLI, FFmpeg, ffprobe, image input | Use oms-video-recreate with my product. Show the proposed shots first. |
| [oms-motion-extract](oms-motion-extract/SKILL.md) | /motion-extract | FFmpeg, ffprobe, image input, MotionHub CLI via npx | Use oms-motion-extract to save reusable typography and movement rules. |

The reference workflows need a local agent that can run commands and inspect stills. Check the selected model's data policy before giving it frames. Studio includes Film as project context. Install optional commands from Skills → Discover before using them in Studio's slash menu. Once installed, the instructions are available offline. External agents control their own invocation and permissions. See [distribution and testing](../docs/tech/skill-distribution.md).
