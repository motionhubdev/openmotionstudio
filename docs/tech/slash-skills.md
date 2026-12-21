# Slash skills in the desktop Studio

> **Status:** Current · **Updated:** 2026-12-20

How a person installs and selects a command for one task.

[One source tree](skill-distribution.md) feeds Studio and external coding agents. Film stays in the agent's base instructions. Install optional commands from Skills → Discover. Type `/` at the start of a message, search by English or Chinese name, id or keyword, and use a click, Enter or Tab to select. Escape closes suggestions. Remove the chip to return to ordinary conversation. A reference attachment alone never invokes a command.

| Command | Result |
| --- | --- |
| `/video-breakdown` | Time-coded analysis in the conversation, optionally a written report |
| `/video-recreate` | A proposed shots.md, then an editable film after the person confirms |
| `/motion-extract` | A checked, project-local one-file MOTION.md |

Only Film has always activation. The [official catalog](skill-distribution.md) supplies command guides on demand. Once installed, they can be selected offline. Uninstalling removes the command from the picker; it does not affect [personal copies](skills.md). All use the same picker as personal skills (ADR 0065), which retain their conversation scope. The host lists metadata and resolves one selected id. No model-facing loader exists. The built-in caller receives the skill for this turn. Persistent coding agents receive an instruction scoped to the current message. Replies to ask_person continue the selected task. Exit it to answer without the skill. Stop, failure and ordinary completion end the command.

The workflows share the reference index and revisioned text observations in references.json via reference_notes. Removing the reference drops these notes. study_reference accepts up to 12 requested seek times. compare_reference returns three paired samples by default or up to six explicit pairs. Image times are requested seeks. See [audiovisual analysis](reference-av.md) for decoded timestamps, sound diagnostics and benchmark data. check_motion validates a local motion and expands its tokens. They can reuse a saved breakdown. References remain isolated under ADR 0027. Agent instructions govern edits and approval sequencing, including on coding agents with their own file access. They are not OS permissions. Persistent measurement caches, automated trajectory fitting and frame-accurate retiming are future work.
