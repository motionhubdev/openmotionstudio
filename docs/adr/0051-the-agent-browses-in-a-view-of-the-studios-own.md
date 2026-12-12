# 51. The agent browses in a view of the Studio's own, driven over its debugger

> **Status:** Accepted · **Date:** 2026-12-11

Where the web pages the agent reads and records for a film are opened, how it drives them, what it may change in them,
and what a recording of one leaves in the project. [The built-in browser](../tech/built-in-browser.md) is how it is
built. It adds a web view of the Studio's own beside [0004](0004-a-films-code-runs-in-a-sandboxed-frame-on-its-own-scheme.md)'s
rule that a film's page reaches no network: that rule stands; the browser is not a film's page.

## Context

A film that introduces a web product needs the product on screen, moving as a person uses it. The agent could only find
pictures and clips (`search_media`, `save_media`) and could not open a page, act in it or record it. The person's own
Chrome would put their every tab and account in the agent's hands; a headless Chrome of the Studio's is the one that
draws films and is closed to the network by design (0021); Playwright and Puppeteer reach an Electron view only through
a remote-debugging port, which hands every program on the computer the app's own renderer.

## Decision

- **The browser is a `WebContentsView` of the Studio's own**, one for each open project, in one partition every project
  shares (`persist:oms-browser`, in `userData`), so a sign-in is made once. It has no preload and nothing of the
  Studio's in it: `sandbox`, `contextIsolation`, no Node; permissions, device and display media denied; downloads
  cancelled; a new window loads in the same view; only `http:` and `https:` navigate.
- **The agent drives it over `webContents.debugger`**, the Chrome DevTools Protocol inside the main process: no port, no
  library, no new process. Its tools are `browse_open`, `browse_snapshot` (the accessibility tree with refs, a secret
  field's value never shown), `browse_act` (trusted input events at an element's box), `browse_edit`, `browse_shot` and
  `browse_record`.
- **It is the top view of the project's window, always on screen**: over the pane's box while the person looks at it,
  else one pixel with the page laid out at its size by emulation. Chromium draws nothing for a view out of sight
  (hidden, covered, nested in another view, off the window or minimised) and then never answers its input, so the
  browser refuses to act while the window is minimised, and on Windows the app turns off native occlusion
  (`CalculateNativeWinOcclusion`) so a window covered by another app keeps drawing.
- **The person is asked** on the approval card before the agent opens a new site (once, for the session, or no), a page
  on this computer or its network (every time), and clicks a control whose name sends, posts, publishes, pays, buys,
  orders, subscribes, deletes, removes or submits. Typing asks nothing. The agent cannot type into a password, card or
  one-time-code field.
- **A page is changed by declared edits, never by the agent's code.** `browse_edit` names a target and an operation
  (`text`, `attr`, `hide`, `remove`, `css`); the Studio's one script, in an isolated world of its own, applies them as
  rules for the page or its site again whenever the page renders or loads. An `on…` attribute, `srcdoc`, a link to a
  scheme but `http:` or `https:`, and a sheet's `@import`, `url()` and `expression()` are refused or removed.
- **A recording is a take**: steps the Studio plays at a person's pace, encoded by its ffmpeg to
  `media/takes/<name>.mp4` (H.264, 30 fps, the take's size, never replacing a file) with `media/takes/<name>.json`
  beside it: `take: 1`, its size, rate and length, its first address, the edits it was recorded with and the events
  (moves, clicks with the element's box, typing, keys, scrolls, edits) at their times. The cursor is not in the picture;
  the film draws it from the events. A take is held to 30 s until clips stream.

## Consequences

- Easier: the agent researches and records a web product without the person's own browser; a take's pointer, clicks
  and zooms stay editable layers; nothing is installed or fetched for it.
- Harder: the browser holds the person's sign-ins for every project, and a page's words reach the agent: its tools say
  that a page is data, its cards guard what reaches beyond the page, and Clear browser data is planned. The view must
  stay on screen, and a minimised window stops the agent's browsing. macOS has not yet been checked.
- Expensive to change: the take's two files and the JSON's version, which films import; the partition, which holds
  people's sign-ins.
- Rules out: the agent running script of its own in a page, a remote-debugging port, and driving the person's own
  browser.
