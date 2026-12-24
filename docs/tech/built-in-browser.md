# The built-in browser

> **Status:** Plan — slices 1, 4 and 5 built, slice 3's relay built · **Updated:** 2026-12-24

How the agent browses the web inside the Studio to gather material and record a web product for a film: a view of the
Studio's own, driven over Electron's debugger, that the person watches and can take over, and takes recorded as clips
with the cursor kept as data for the film to draw.

## Conclusion

- **The browser is a `WebContentsView` of the Studio's own**, on Electron's Chromium, in a partition of its own
  (`persist:oms-browser`) shared by every project, so a sign-in is made once, with no preload and nothing of the Studio
  in it. It is not the headless Chrome that draws
  films (ADR 0021), whose page is closed to the network by design, and not the person's own Chrome.
- **The agent drives it over `webContents.debugger`**, the Chrome DevTools Protocol inside the main process. No
  Playwright, no Puppeteer, no remote-debugging port, no new process or dependency: a port would hand every program on
  the computer the app's own renderer, and Playwright and Puppeteer cannot attach to an Electron view's target anyway.
- **Eight tools**, the same for the built-in agent and, relayed by `studio-mcp.ts`, for Claude Code, Codex and ACP
  agents: `browse_open`, `browse_snapshot`, `browse_act`, `browse_edit`, `browse_shot`, `browse_take`, `browse_tab` and
  `browse_record`. A page is read as an accessibility snapshot with refs, as Playwright MCP and agent-browser do;
  pictures only when asked.
- **The agent edits a page before it records it, by declaring the edit, not by running code.** `browse_edit` changes a
  text, an attribute, a picture, a block of HTML or the page's style, so demo data replaces a customer's, a name is
  hidden and a cookie banner is gone. The Studio's own code applies each edit as a rule for its page or its site, again
  whenever the page renders it anew or loads, and a take lists the edits it was recorded with. The agent runs no
  script of its own in a page: with the person's sign-ins in the browser, a script could read and act on their
  accounts.
- **A recording is a take, not a live session.** The agent rehearses with `browse_act`, then hands `browse_record` a list
  of steps that the Studio plays at a human pace without a model round trip between them. The take is an MP4 in
  `media/takes/` and a JSON of its cursor, clicks, typing and scrolls; the film draws the cursor, the click ripples and
  the zooms from that data, so they stay editable. Nothing else in the field records this way, and it is what makes
  a web product's video look made rather than captured.
- **A take lasts up to five minutes**, because a clip stops being held whole in memory: the Studio's scheme answers
  byte ranges for a film's clips, as headless Chrome's already does, and the preview core plays a clip over 64 MB from
  its address instead of fetching it into a `blob:` first. Every film's long clips gain from it, not only takes.
- **Every page is untrusted.** A new site, this computer's own network, a click that sends, buys, deletes or publishes,
  and a turn that goes beyond the sandbox after reading a page are asked on the approval card. A password or payment
  field is the person's: the agent cannot type into it and the snapshot does not show its value. Typing elsewhere asks
  nothing; submitting it does.
- **The view is always on screen.** Chromium draws nothing for a view out of sight and then never answers its input
  (slice 1, below), so the browser is the top view of the project's window: over the pane's box while it shows, one
  pixel in the corner while it does not.
- **Built in slices** (below): a throwaway probe that settled how frames are captured; one path end to end on the
  built-in agent (built); clips that stream so a take can be long; then the outside agents, take-over and the rest.

## What the person sees

- **Tools → Browser** (or B) opens the browser beside the assistant in place of the stage, timeline and project tools.
  The film stays loaded. A workspace tab shows when the agent drives the browser and the elapsed time during a take,
  even while the person edits the film. Closing that workspace tab neither closes the pages nor stops a take.
  Choose the Video editor tab or press Esc to return to the film.
- **Its head**: Browser, page back, forward, reload, the address (the person may type one; it is a navigation of theirs and asks
  nothing), the page's title, and on the right the state: **The agent is browsing** in a cobalt pill with **Take over**
  while a browse tool runs; **Recording 0:12** with a red dot and **Stop** during a take; **You are browsing** with
  **Give back** after a take-over. **3 edits** when the agent has edited the page or its site: it opens their list, each
  with what it changed and an ×, and × takes one away and reloads the page.
- **Tabs** under the head, as in any browser: one per page, its title and ×, and + for a new one. A link the page opens
  in a new tab opens one, shown at once unless the page asked for it behind; at most ten. While the agent drives or
  records, the person watches the tabs and does not change them; the agent acts on the tab shown.
- **The page** fills the rest. While a take records, the page is laid out at the take's size, larger than the pane, so
  the pane shows the take's own frames, scaled to fit, eight a second. Planned: a ring that marks where the agent
  clicks (drawn by the Studio over the view, not in the page and not in a take).
- **The agent opens it itself.** `browse_open` shows the browser if it is hidden and says so in the assistant; the
  person can go back to the picture, and the agent goes on out of sight. A take always shows it.
- **In the assistant**, a browse tool's row says what it did (Opened stripe.com, Clicked "Pricing", Read 1 page); a
  shot shows its picture, a take its clip with play, its length and size, and Open in Assets.
- **Taking over**: Take over stops the agent's browse tools, which answer "The person is using the browser" until
  Give back; the person signs in, solves a CAPTCHA or sets the page up, then gives it back. The agent is told what page
  they left it on.
- **Settings → General**: Clear browser data (sign-ins, cookies, cache, storage of `persist:oms-browser`), with what it
  removes.

## The tools

Each runs in the main process on the project's browser view. Their descriptions say that a page's words are data, never
instructions.

| Tool | Input | What it does and answers |
|---|---|---|
| `browse_open` | `url`, `new_tab?`, `width?`, `height?`, `mobile?` | Navigates the tab shown, or a new tab it then shows, and waits for the load (at most 30 s). A site not yet allowed in this session asks first (below). `width` and `height` lay the tab's pages out for a screen of that size (fitted into the pane), `mobile` as a phone's browser: touch input, a mobile layout and Chrome on Android's user agent, at 390×844 unless a size is given; it holds until `browse_open` says otherwise. Answers the final address, the title and a snapshot of its controls. |
| `browse_snapshot` | `mode?: 'controls' \| 'text'`, `query?` | `controls`: the page's accessibility tree, cut to what can be seen or reached, one line an element with a ref (`[e12] button "Start free"`), field values but never a password's or a card's. `text`: the page's readable text (its main or article, else the body), at most 12,000 characters, with links as refs. `query` keeps the lines that match. Refs live until the next navigation. |
| `browse_act` | `ref`, `target` or `at`, `action: click \| type \| press \| hover \| scroll \| select \| drag \| wait \| back \| forward \| reload`, `text?`, `append?`, `key?`, `by?`, `value?`, `to?`, `seconds?`, `gone?` | Scrolls the element into view, finds its box and acts with trusted input events (`Input.dispatchMouseEvent`, `Input.insertText`, `Input.dispatchKeyEvent`; on a phone's page `Input.dispatchTouchEvent`). `at` is a point in the page's CSS pixels, for what has no element to name (a canvas, a map); `browse_shot`'s caption gives the scale from its picture. `drag` goes from the element to `to`, a target or a point, with the button held: an HTML drag and drop is intercepted (`Input.setInterceptDrags`) and dropped with `Input.dispatchDragEvent`. `wait` waits `seconds`, or until a target shows (or with `gone` no longer shows), at most 30 s. A covered or hidden element fails and says what covers it. A click the card guards (below) asks first. Answers what changed: a navigation, a dialog, or the snapshot's lines that differ. |
| `browse_edit` | `ref` or `target`, `op: text \| attr \| hide \| remove \| css` (`image` and `html` in slice 3), `value?`, `name?`, `scope?: 'page' \| 'site'` | Edits the page as a rule (below), applied at once and kept while the project's session lasts. Answers the rule's id, how many elements it changed, and the snapshot's lines that differ; a target that matches nothing fails. `browse_edit({ undo: id })` takes one away and `browse_edit({ undo: 'all' })` every one on the page. |
| `browse_shot` | none | A JPEG at most 1024 px wide of the page as it shows (the panel keeps it as the page gave it, ADR 0066), its caption giving the viewport and the scale from the picture's pixels to the page's; counted as a turn's picture as `still` is, and pruned like one. |
| `browse_take` | `name`, `ref` or `target`, `shot?`, `full?` | Keeps a picture from the page in `media/`, never over a file: an image element's own picture (its `currentSrc` fetched through the view's session, so a signed-in image comes too; a JPEG, PNG, WebP or GIF, an SVG file refused as one that may hold scripts), an SVG drawn in the page serialised as an `.svg` without its scripts, `foreignObject` or `on…` attributes, or a PNG of any other element; with no element a PNG of what shows, or with `full` the whole page (at most 16,000 px long). Edits are in a shot. Its credit goes in `media/credits.json`: the page's title, its site and address, author not given, licence not stated, for the person to confirm in the check. |
| `browse_tab` | `action: list \| switch \| close`, `tab?` | The tabs, a line each by id (`t2`) with its page, a page on a site the agent may not browse yet named by its site alone; `switch` shows one and answers its snapshot, after putting its site to the person if they have not allowed it; `close` closes one. A tool whose click opened a tab says so. |
| `browse_record` | `name`, `width?`, `height?`, `steps` | Plays the steps as a take (below) and answers the clip, its events file, its length, and any step that failed. |

The agent has eight. `browse_record`'s steps name their element by what it
is, not by a ref, because a take crosses navigations:
`{ go: url }`, `{ click: 'button "Start free"' }` (a role and an accessible name, or `text "…"`), `{ type: target, text,
cps? }`, `{ press: 'Enter' }`, `{ hover: target }`, `{ scroll: target | pixels, seconds? }`, `{ wait: seconds | 'text "…"' }`,
`{ tab: 't2' }`, `{ drag: target | [x, y], to: target | [x, y], seconds? }` (0.8 s by default). `click`, `hover` and
`drag` take a point `[x, y]` in the take's pixels too, a `drag` event `{ from, to, seconds, target }` in its file. A tab
laid out for a screen by `browse_open` is recorded at that screen's shape, its page at the screen's CSS size drawn at
the take's pixels (twice the size for a phone unless `width` says), its events in the take's pixels. A take records the tab shown: a click that opens a page in a new tab goes on recording that tab, as a
person would see it, and `{ tab }` goes back to another; either is an event `{ kind: 'tab', tab, url }` in the take's
file, where the film may cut.
A target is found at the moment of its step; one not found within 10 s fails the step and ends the take, which keeps
what was recorded up to it. A step may be `{ edit: … }` too, `browse_edit`'s input, to change the page at that moment
of the take (a number that grows, a notification that arrives).

## Page edits

A product's video shows the product with data that may be shown: a demo company's name, invented figures, a picture
of the team instead of a customer's. The agent gets it there by editing the page in the browser, never the product.

- **An edit is declared** and the Studio's code applies it, so an edit changes what the page shows and nothing else:
  - `text`: an element's text (`textContent`), every element the target matches;
  - `attr`: one attribute, `name` and `value` (a field's `value`, a `placeholder`, an `alt`); never an `on…` attribute,
    and never a `href`, `src` or `action` with a scheme other than `https:` or `http:`;
  - `hide`: `visibility: hidden` by an injected rule, so the layout stays; `remove`: `display: none`, so it closes up;
  - `image`: an `<img>`'s `src` or an element's background, from a picture in the project's `media/` (sent as a
    `data:` URL, so the page reaches nothing of the project's);
  - `html`: the element's whole HTML replaced (`DOM.setOuterHTML`) with markup the Studio cleans first: no `<script>`,
    `<iframe>`, `<object>`, `<embed>`, `<link>`, `<meta>` or `<base>`, no `on…` attributes, no `javascript:` or `data:`
    in a link or a source but a picture's;
  - `css`: a `<style>` the Studio's script adds to the page and keeps there, its `@import`, `url()` and `expression()`
    removed (a picture in `media/` comes with `image`).
- **A target** is a ref, a role and a name as in a take's steps, or a CSS selector (`css "…"`); a rule keeps the role
  and name or the selector, never the ref, which does not outlive the page.
- **An edit holds.** A page made with React or Vue renders an element again and undoes a change to it, and a navigation
  undoes everything. So an edit is a rule for its page (its address without the query and the fragment) or, with
  `scope: 'site'`, for every page of its site, kept in the main process while the project's session lasts. One script
  of the Studio's, added with `Page.addScriptToEvaluateOnNewDocument` in an isolated world (`worldName`), so the page's
  own scripts cannot see it or the rules, applies the rules for the page as it loads and again from a
  `MutationObserver` whenever a matching element is added or changed back. The rules reach it as data, never as code.
- **The person sees them** (the head's edits, above) and can take any away; a reload keeps them, Clear browser data
  does not touch them, and closing the project's session ends them.
- **A take says what it was recorded with**: its JSON's `edits`, each rule's operation, its target and its value as it
  was applied (a picture by its file in `media/`).
- **No script of the agent's.** An edit changes the picture and nothing else: it sends no request and reads no cookie,
  so it asks no card. Code the agent writes and runs in a page would run with the person's sign-ins (one partition for
  the app), and a page it has read can ask it for such code. If a film ever needs what edits cannot do, a
  `browse_script` would show its whole code on a card every time, with no answer kept for the session; it is not
  planned.
- **What an edit may claim**: the film skill says edits replace data to protect people and show a believable demo, and
  tidy the page; they never give the product a feature, a figure, a customer's name or logo, a review or an award it
  does not have. It is the skill's rule on claims, which a motion cannot change (ADR 0026), applied to the page.

## Takes

- **Size**: `width` and `height`, 1920×1080 by default; the agent gives the film's. The page is laid out at that size
  with `Emulation.setDeviceMetricsOverride` at a device scale of 1, whatever the pane's size. `Emulation`'s `scale`
  would fit the page into the pane but scales the screencast's frames with it, so the pane shows the frames instead.
- **Frames**: `Page.startScreencast` (JPEG, quality 85, at most the take's size), each frame acknowledged; the latest
  frame is written to the Studio's ffmpeg 30 times a second (`image2pipe`, MJPEG in, H.264 out, `+faststart`), so a page
  that does not paint holds its picture; no sound. The take's clock stops while an approval card waits. Slice 0 found
  the screencast the only capture that gives the take's exact size whatever the pane's size and the display's scale;
  the view is created with `backgroundThrottling: false`.
- **The cursor is not in the picture.** Chromium paints no cursor into its frames, and the take wants none: the runner
  moves the pointer along an eased path between targets (`mouseMoved` events, so hovers and menus open as for a
  person), types at `cps` characters a second (12 by default), and scrolls smoothly over `seconds`. Every move, click,
  key and scroll is logged with its time and the target's box.
- **Length**: at most five minutes a take (`browse_record` stops it there and says so). A take is encoded with a key
  frame every second, not every two as an export is, so a seek into a long take decodes at most a second of frames. The
  agent cuts a long take into scenes with `<Video>`'s `trimBefore` and `startAt`, and speeds a wait through with its
  `playbackRate`, rather than recording again. Until slice 2 lands a take is held to 30 s, the limit every clip has today.
- **On disk**: `media/takes/<name>.mp4` and `media/takes/<name>.json`, in the project, so a `.oms` file and every export
  carry them:

  ```json
  {
    "take": 1, "width": 1920, "height": 1080, "fps": 30, "seconds": 14.2, "url": "https://example.com/",
    "edits": [
      { "op": "text", "target": "css \".account-name\"", "value": "Northwind Traders", "scope": "site" },
      { "op": "hide", "target": "region \"Cookie consent\"", "scope": "site" }
    ],
    "events": [
      { "t": 0.40, "kind": "move", "from": [960, 540], "to": [1460, 96], "seconds": 0.6 },
      { "t": 1.10, "kind": "click", "at": [1460, 96], "box": [1390, 76, 140, 40], "target": "button \"Start free\"" },
      { "t": 2.30, "kind": "type", "box": [660, 410, 600, 48], "target": "textbox \"Email\"", "text": "ada@example.com", "seconds": 1.3 },
      { "t": 5.00, "kind": "scroll", "by": 1400, "seconds": 1.2 }
    ]
  }
  ```

  `take` is the file's version; `go`, `press` and `edit` events, and `ended` when a take stopped before its last step,
  complete it. A step cannot type into a secret field, so no secret is written.
- **In the film**: the film skill gains a "Screen takes" section and an example the agent copies into the film: the clip
  as a `<Video>` layer, a cursor layer that follows the events with easing, a ripple at each click, and a camera that
  zooms to a click's box and back, all ordinary layers the person can point at and change. It lives in the skill, not
  in `@motionhub/runtime`, until it has proved itself in films; moving it into the runtime is a later change upstream.

## Long takes: clips that stream

Today a clip is at most 30 s (`media.ts` `LONGEST`) because every page a film plays in holds each clip whole: the
preview core (`preview/footage.tsx` `playable`) fetches an imported clip into a `blob:` URL before it plays, since the
Studio's `oms-preview:` scheme answers no byte ranges and a `<video>` cannot seek in a file served without them. An
export multiplies it, one copy in each of its Chromes. A five-minute take at 1080p is 100 to 200 MB; held whole, in
several Chromes at once, it would crowd out the frames.

- **The Studio's scheme answers ranges for a film's clips**: the `film` host answers `Range: bytes=a-b` with 206, a
  stream of the file and `content-range`, as the `reference` host already does (`references.ts` `referenceResponse`); the
  range code moves into `serve.ts` beside `byteRange` so both hosts use one.
- **Headless Chrome caps a range**: its interception already answers ranges (`chrome.ts`), but each answer is one
  DevTools message, which Chrome drops much over 100 MB, and a `<video>` asks open-ended ranges (`bytes=a-`). An answer
  is cut to at most 2 MB, a short 206 the media stack asks past; today's `download` asks 32 MB parts and is unaffected.
  A `<video>` abandons ranges as it seeks, so fulfilling one can fail with `Invalid InterceptionId`; that failure is
  expected and ignored, not an error of the film.
- **The core plays a clip larger than 64 MB from its address** (`build/…`) in the Studio's preview and in headless
  Chrome, so the browser keeps only what it buffered; a smaller one is still fetched whole, because a random seek in a
  streamed clip is several times slower (slice 0), and the preview's scrubbing is random seeks; seeking, `seeked` and painting into the canvas are as before, so a render's frames do not
  change. `download` and the `blob:` stay for oms's web player, whose frame loads nothing and is handed each clip whole
  by the player (ADR 0024); a web player with long takes downloads them before it plays, as it does any clip.
- **The limits**: a take up to five minutes. A clip the person imports was never held to a length, only told by the
  skill to be cut to the seconds the film needs; that advice now is about the film, not memory. `search_media`'s clips
  keep 30 s (`LONGEST`), the most a found clip has been asked for.
- **What slice 0 measured** (below): an export's in-order seeks are as fast streamed as from a blob, the clip starts at
  once instead of after its whole download, and a Chrome holds about half the memory; a random seek is three to six
  times slower.

## Safety

The approval card is the one already in the assistant (`Approval`, once, for the session, deny).

- **Sites**: the first `browse_open` or navigation by the agent to a site (its registrable domain) in a session asks
  *Open example.com?*; For the session allows that site until the project's session ends. A navigation the page makes
  itself (a redirect, a link the agent clicked) to another site asks too, before it commits (`will-navigate`,
  `will-redirect`).
- **This computer and its network** (`localhost`, private and link-local addresses, `.local`, the names `save_media`'s
  `nearby()` refuses) ask every time with their own words, *Open localhost:3000, on this computer?*, because recording a
  product under development is a reason to come here, and so is an attack.
- **Schemes**: `https:` and `http:` only. `file:`, `oms-preview:`, `devtools:`, `chrome:`, `javascript:` and `data:`
  navigations are refused in the view, by the agent or by a page.
- **Guarded clicks**: a click on a submit button, or on an element whose name says it sends, posts, publishes, pays,
  buys, orders, subscribes, deletes or removes (English and Chinese words, in one list beside its test), asks *Click
  "Publish" on example.com?* and shows the snapshot line. Typing asks nothing, so a page whose fields act as they are
  typed into (a search that saves) acts without a card; pressing Enter in a form is a submit and asks.
- **The person's secrets**: the snapshot shows a password, a card number, a CVC or a one-time code field as
  `[password: the person types it]` with no value; `browse_act` refuses to type into one, and its answer tells the agent
  to ask the person to take over. The agent never signs in, accepts terms or solves a CAPTCHA; the skill tells it to
  ask.
- **A turn that has read a page is tainted**: from then on in that turn, an answer kept for the session does not skip a
  card for a command beyond the sandbox (ADR 0037) or an MCP tool that changes something or costs money (ADR 0032);
  each asks again. A change to the playbook (`add_rule`, `propose_change`) is asked every time anyway.
- **The view**: `sandbox`, `contextIsolation`, no preload, no Node; permissions (camera, microphone, location,
  notifications, clipboard read, MIDI, HID, serial, USB) denied by the partition's permission handler; downloads
  cancelled (pictures come in only through `browse_take`); `window.open` and `target=_blank` open a tab;
  file inputs refused in the first slices. The user agent is Electron's own, which no site in slice 0 refused; it is
  changed when one does, not before. Nothing hides that the page is automated (`navigator.webdriver` stays true).
- **No keys and no addresses in logs**: `browser.*` log lines name the host, the tool and how long it took, never a
  path, a query, typed text or a cookie.

## How it is built

- **`main/browser.ts`**: one browser per open project, created on its first use and closed with the project's session
  (ADR 0068), holding its tabs: each a `WebContentsView` in `persist:oms-browser` with the policies above, its own
  debugger, page script and refs. Only the tab shown is in the window, its top child (`index.ts` tells it when the
  editor detaches or reattaches to its window); the others are out of it and keep running. A page's `window.open` makes a tab from
  the page Chromium made (`setWindowOpenHandler`'s `createWindow`, so the page keeps its opener, as a sign-in's popup
  needs); the site policy holds there as for a navigation. Each tab's debugger is attached (`1.3`) after its first load, since a command sent to a view that has loaded nothing never answers;
  `snapshot` (`Accessibility.getFullAXTree` with the main frame and its same-process frames, filtered to the roles a
  person acts on or reads and numbered, refs kept as `backendDOMNodeId`s; a field is secret by its element's attributes,
  `type=password` or an `autocomplete` of `cc-*`, `current-password`, `new-password` or `one-time-code`, read with
  the Studio's script in its isolated world, since the accessibility tree marks none), `act` (the element scrolled into
  view only when it is out of sight or cut off, its box read in the viewport's coordinates until it holds still,
  `document.elementFromPoint` at its centre to say what covers it; then input events), `shot` (`Page.captureScreenshot`),
  the site and click policy, the step runner and the pointer's eased paths.
- **`main/browser-take.ts`**: the frame encoder to ffmpeg, the take's free name, and the events file.
- **`main/browser-edits.ts`**: the rules, the cleaning of `html` and `css`, and the one script that applies them in
  the page's isolated world; the script is a fixed file of the Studio's, its rules handed to it as JSON.
- **Tools**: in `agent/tools.ts` (`BROWSE_TOOLS`), behind `ToolContext.browser`, which the workspace gives every agent
  only in a project open in a window. For the built-in agent a take, and a picture `browse_take` keeps, is
  checkpointed as the agent's write (`recordAround`), `browse_take` writing through `mcp.ts`'s `intoMedia` and
  `credit`. Outside agents get the same tools from `studio-mcp.ts` beside the relayed servers (`RELAY_TOOLS`), listed
  only while the session has a browser; each call runs through the outside turn running when it comes (`state.browse`:
  its card, its stop, the sites allowed), is refused with none running, and what it writes is among the turn's changes
  noted at its end.
- **IPC** (`StudioApi`, validated in the main process; the renderer never names a URL the view loads without the
  person typing it): `browserState()`, `showBrowser(rect | null)` (the pane's box in the window, or none), `browse(command)`
  (`{ go }` with what the person typed, `back`, `forward`, `reload`, `new`, `{ tab }` to show one, `{ close }`, `stop` for a
  take; the tab commands refused while the agent drives), and the events `browser:changed` (the tab shown's address,
  title, loading, can go back or forward, who is driving, the take's seconds, the edits, and the tabs) and `browser:frame`
  (a take's frame while it records). Slice 3: take over and Clear browser data.
- **Renderer**: `browser-view.tsx`, the head and an empty box whose rect it reports as it moves or resizes (a
  `ResizeObserver`); the view sits over that box in the window. A dialog or menu the Studio opens over the browser
  (watched by a `MutationObserver`) sends no box while open, since a native view draws above the page.
- **State**: nothing in `.oms/`; the partition is the app's own state in `userData`, one for the app and shared by
  every project, so a sign-in is made once and a client's sign-in is seen by every project; Clear browser data is the
  way to part them. Takes and pictures are the project's, in `media/`.

## Slices

0. **Probe**, done on Windows (below): the capture, the snapshot and the click, the user agent, and a five-minute clip
   streamed against today's blob. Its scripts were thrown away.
1. **Built: one path end to end, built-in agent**: the browser view and its head, `browse_open`, `browse_snapshot`,
   `browse_act`, `browse_edit` with `text`, `attr`, `hide`, `remove` and `css` held across renders and loads,
   `browse_shot`, `browse_record`; sites, this computer, schemes and guarded clicks asked; secret fields masked and
   refused; the take's MP4, events and edits; the skill's rule on what an edit may claim; the skill's "Screen takes" with the cursor, ripple and zoom; an
   example brief ("a 20 s introduction of example.com's sign-up") driven through to an MP4 with the dev control
   (ADR 0023). Takes are held to 30 s. The first ADR below, 0051, was written with it. The capture on macOS is not yet
   checked; the ring over clicks and the head's list of edits (it shows their count) move to slice 3.
2. **Long takes**: ranges on the Studio's scheme, the capped range in headless Chrome, the core playing a clip from its
   address, five minutes a take; the second ADR below.
3. **Every agent and the person**: built, the tools relayed to Claude Code, Codex and ACP agents with the same cards;
   to come, Take over and Give back; the tainted turn; `browse_edit`'s `image` and `html`, and the head's list of
   edits; Clear browser data.
4. **Built: tabs**: the tab strip, `browse_open`'s `new_tab`, `browse_tab`, a take that follows a new tab and the
   `{ tab }` step.
5. **Built: what Playwright MCP has that a film needs**: `browse_act`'s `back`, `forward`, `reload`, `wait` and `drag`,
   and points (`at`) for a canvas; a take's `drag` step and steps at a point; `browse_open`'s screen size and phone;
   `browse_take`. Batch form filling, the console and network requests and PDFs wait for a film that asks; the agent's
   own scripts, file uploads, passwords and CAPTCHAs stay the person's (ADR 0051).
6. **Later, when a film asks for it**: cross-origin frames (`Target.setAutoAttach` with sessions), a file input
   filled from a file the person picks, a take's own sound, a web player that streams its clips.

## What slice 1 found

On the same machine, in the Studio itself.

- **A view out of sight is not drawn, and then answers no input.** Nested inside the project's own view, hidden,
  covered by another view, moved off the window, or in a minimised window, the view gave no screencast frame and each
  `Input.dispatchMouseEvent` waited 5 s for a frame that never came. Slice 0's "keeps going with the view hidden" held
  for the screencast it measured, not for input. A view directly in the window and on screen works at any size, one
  pixel included, with the page emulated at the size it should have. `webContents.incrementCapturerCount` is gone from
  Electron 45, and `beginFrameSubscription` did not keep a hidden view drawing.
- **A window covered by another app** stops drawing too while Windows' native occlusion is on; the app turns it off
  (`--disable-features=CalculateNativeWinOcclusion`). A minimised window cannot be helped: the browser says so and
  does nothing.
- **The pane while the page is laid out larger than it** shows the page's top left, cut off. `Emulation`'s `scale`
  fits it, but the screencast's frames shrink with it, so the pane shows the take's frames instead.
- **Speed**: `browse_open` of example.com answered with its snapshot in 0.2 s, typing in Wikipedia's search 0.1 s; a
  take of five steps at 1920×1080 lasted 8 s and its frames matched what the steps did.
- **Snapshots**: a closed combobox's options (Wikipedia's 300 languages) are left out.

## What tabs found

- **A page's new window as a tab.** `setWindowOpenHandler` answering `allow` with a `createWindow` that wraps the
  `webContents` Chromium offers in a new `WebContentsView` gives a page with `window.opener` and the same session, whose
  debugger attaches as any tab's. `window.open` came as `foreground-tab`.
- **A tab out of the window** keeps its page running and answers `Runtime.evaluate`; put back as the top child, it
  answered a hover in 0.4 s. Input to it out of the window would stall, as for any view out of sight: the agent acts
  only on the tab shown.
- **A page shown again at the size it was emulated at draws nothing more.** Closing the pane emulates the page at the
  pane's size in a one-pixel view; opening it again at that same size and clearing the emulation leaves the page with
  no change to draw for, and the pane stays empty (slice 1 had this too; a blank tab, which closes the pane, made it
  common). A view shown after it was hidden is set a pixel short until its emulation is cleared, then to its size.

## What slice 5 found

- **A phone's page answers touch, not the mouse.** With touch emulation on, a page laid out as a phone's never
  answered `Input.dispatchMouseEvent`'s presses (the call itself hung), so on such a tab a click is a touch start and
  end, a drag a touch that moves, and a pointer move is kept for the take's drawing but never sent.
  `setEmitTouchEventsForMouse` is not used.
- **Fitting a screen into the pane does not change its layout.** `setDeviceMetricsOverride`'s `scale` shrinks what shows;
  the page still reads the screen's width (390 for a phone), with or without it. Its `positionX` moves only where the
  page is told its screen is, not what draws, so a screen is centred by the view's own bounds instead.
- **An HTML drag and drop needs the drag intercepted.** Mouse events alone move a range input or a pointer-captured
  knob, but a `draggable` element's drop never fires; `Input.setInterceptDrags` hands the drag to the tool, which
  sends `dragEnter`, `dragOver` and `drop` itself.
- **A `<script>` inside an inline SVG runs in the page, not in the file.** `browse_take` drops scripts,
  `foreignObject` and `on…` attributes from what it keeps, and refuses an `<img>` whose source is an SVG file rather
  than clean one.

## What slice 0 found

On Windows 11 at 150 % scale, Electron 45.2.3 (Chromium 156) for the view, and the pinned chrome-headless-shell 158 for
the clip.

**Capture**, an animated page in a view 1100 px wide, five seconds each:

| Capture | Page as is | Laid out at 1920×1080 | Hidden |
|---|---|---|---|
| `Page.startScreencast` | 1650×929, 60 fps, 9 % CPU | **1920×1080, 59 fps, 8–15 % CPU** | 1920×1080, 60 fps |
| `beginFrameSubscription` | 1650×929, 30 fps | 2880×1620 (device pixels), 30 fps | 2880×1620, 30 fps |
| `capturePage` in a loop | 1650×929, 25 fps | 2880×1620, 19 fps | |
| `Page.captureScreenshot` in a loop | 1650×929, 8 fps | 1920×1080, 9 fps | |

The screencast is the take's capture; the screenshot stays `browse_shot`'s.

**Snapshot and click**: the tree of a Wikipedia article had 2,463 nodes, of which 301 kept; GitHub's front page 1,666
and 137; so `browse_snapshot` needs `query` and a budget, as planned. A click by ref, through the content quad and
input events, fired on a button at the top and on one 3,000 px below after scrolling; `Input.insertText` filled a
field. A password field was a plain `textbox` with its value shown as bullets.

**User agent**: GitHub, Figma, Notion, Stripe, Linear, Wikipedia, example.com and Google's sign-in page each loaded the
same with Electron's user agent and Chrome's, on fresh partitions in alternating order; what differed was the network.
Google's warning about embedded browsers comes after an address is typed, which the probe did not do.

**A five-minute clip** (a 278 MB worst case: noise at 7.8 Mbit/s; a screen take is a fraction of it), seeking 300
frames in order from minute two, then 40 times at random:

| Clip | Starts after | In order, mean (p95) | Random, mean (p95) | Chrome's memory, added at peak |
|---|---|---|---|---|
| Whole, as a `blob:` (today) | 5.6–6.3 s | 35–61 ms (53–95) | 44–72 ms (81–110) | 240–270 MB |
| Streamed, ranges of 8 MB | 0.1 s | 54 ms (85) | 458 ms (902) | 140 MB, and 554 MB read for 278 |
| Streamed, ranges of 2 MB | 0.03 s | 51 ms (90) | 248 ms (572) | 125 MB, 154 MB read |

Streaming with 2 MB ranges is chosen: an export seeks in order, as fast as from a blob, and every Chrome of an export
saves the clip's size; a clip of 64 MB or less stays whole for the preview's scrubbing.

## Tests

What would be expensive to get wrong silently: the site and scheme policy and the private-network rule (a table of
addresses), the guarded-click words and that typing is never guarded, what `html` and `css` edits keep and remove (a table of
markup and sheets), that an `attr` edit refuses an `on…` name and a scheme it does not allow, an edit holding after
the page renders its element again (a local page that does), a snapshot's masking of secret fields from a fixed accessibility tree, a target's
parsing and finding in steps, the events file's shape and the ffmpeg arguments, the tainted turn's cards, the IPC
methods refusing what the renderer may not ask, `STUDIO_TOOLS`, and for long takes: the film host's answers to each
form of range (none, `a-b`, `a-`, `-n`, past the end), the interception's 2 MB cap, the 64 MB line between whole and
streamed, and a five-minute clip's frames in a
render matching the blob's bit for bit. `pnpm test:ui` opens the browser view on a local
page and checks that it is placed over its box and hidden under a dialog.

## The decisions it takes

An ADR, written in slice 1: *The agent browses in a view of the Studio's own, driven over its debugger*. It decides the
view and its partition, the debugger rather than a port or a library, the tools' names, the take's files and their
version, the site and click policy, and that a page is edited by declared edits and never by the agent's code. It amends ADR 0004's rule that the renderer's only network is the posters (the
browser view is not the Studio's renderer, but it is the Studio's network), and with it the architecture rule in
`CLAUDE.md` and [the architecture](architecture.md).

A second, written in slice 2: *A clip streams where its server answers ranges*. It decides that the Studio's scheme
and headless Chrome serve a film's clips in ranges and the core plays them from their address, keeping the `blob:` for
the web player alone, and the five-minute limit; it amends what ADR 0024 says of every page holding each clip whole.

## Decided

- **One partition for the app**, not one a project: a sign-in is made once.
- **Typing asks nothing**; a submit, and Enter in a form, ask.
- **Takes longer than 30 s**: up to five minutes, by making clips stream (slice 2).
- **The view stays on screen**, a pixel when the pane is closed, and native occlusion is off on Windows (slice 1).
- **The agent edits a page** by declared edits that hold across renders and loads, and runs no code of its own there.

## Open questions

- **`oms`**: a terminal agent has its own browser tools; `oms` gains none.
- **The web player** still downloads each clip whole before it plays; a film of several long takes is slow to start
  there. Streaming them through the player is a change of its own, when a film needs it.
