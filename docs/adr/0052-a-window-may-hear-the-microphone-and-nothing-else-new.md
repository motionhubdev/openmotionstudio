# 52. A Studio window may hear the microphone, and nothing else new

> **Status:** Accepted · **Date:** 2026-12-14

Which Chromium permissions the Studio's own windows grant, and to whom, now that a person records their narration in
the Studio ([your own voice](../tech/your-own-voice.md)).

## Context

Recording a line needs the microphone in the renderer: `getUserMedia` and `MediaRecorder` are where the audio is. Until
now Home's and each project editor's sessions set no permission handler, and Electron grants every request a session has
no handler for: a film's code in its preview frame ([0004](0004-a-films-code-runs-in-a-sandboxed-frame-on-its-own-scheme.md))
could have asked for the microphone, the camera or the screen and been given them (on Windows and Linux without the
system asking). The built-in browser and plugin pages already refuse everything.

## Decision

- Every window's session goes through one rule (`apps/desktop/src/main/permissions.ts`, `mayUse`): only the window's
  main frame at the interface's own URL (its files, or the dev server in a dev build) is given anything, and only
  `media` for audio alone, the clipboard write and full screen. A frame inside it, any other page, the camera, the screen,
  devices (HID, serial, USB) and every other permission are refused, checks as well as requests.
- The audio crosses to the main process as bytes through `StudioApi.recordTake`; the renderer names a line, never a path.
- On macOS the app is signed with `com.apple.security.device.audio-input` (`build/entitlements.mac.plist`, beside
  electron-builder's defaults) and declares `NSMicrophoneUsageDescription`; macOS asks the person on the first take.

## Consequences

- A film's frame and the windows' pages lose permissions Electron had granted them silently; the interface keeps the
  two it used. A new permission the interface needs is added to `mayUse` and its test.
- The entitlement is on every signed build, whether or not the person ever records; macOS still asks before the first
  capture and the answer is theirs in System Settings.
- Capture stays in the renderer: a device list, a level meter and the browser's own device handling come for free, at
  the cost of this rule having to hold.
