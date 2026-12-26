# Design

> **Status:** Current · **Updated:** 2026-12-26

The Studio's visual system: its identity, colour, type, shape, icons, the workspace's layout, and the rules components follow.

OpenMotionStudio is an agent video editor for AI creators with a discerning eye for visual design. Visual quality and interaction quality are the first priorities in every OMS interface decision. Review hierarchy, spacing, action placement and feedback together in the rendered interface.

## Identity

The Studio keeps motionhub's paper, ink and type (`brand/BRAND.md` in `motionhubdev/motionhub`) and has a mark of its
own, apart from the catalogue's ball in flight: the **eased square**, a rounded square split by an ease-in-out curve
into a deep and a mid vermilion, the curve drawn light along the seam. It is animation's slow, fast, slow, and reads
as the S of Studio. Vermilion is the mark and the one action a screen asks for; cobalt, the one cool colour, is where
the person's attention is. The interface stays quiet so the film is loud: no colour on screen but the film's, the
film sits on ink, and each colour has one job. The Studio and its website (openmotion.studio, kept in the private
`motionhubdev/openmotionstudio-web`) share one palette, by the same token names and values.

- **Vermilion (`--accent`)** is Export, and nothing else: the one action a screen asks for, in the mark's colour, raised
  as the website's Download is (`--accent-edge`, `--accent-lift`). At most one on a screen.
- **Cobalt (`--cobalt`)** is where the person's attention is: what they mark on the picture (a box, its number, its
  flag on the timeline, its chip by the message) and what they select or point at; what is running or playing now (the
  step of the agent's plan under way, a task's progress, the line being said, Pick or Region while on); the keyboard's focus, a 2 px ring; and the second phrase of a headline, as the website's headlines
  have it: Home's, set large and centred on one line, and the first run's, on a line of its own. Never a button's fill but a play button's, never body copy,
  never a result.
- Buttons, links, switches, the current tab and the playhead are ink (`--text`), never a colour. A result is `--good` or
  `--bad`, a rose kept apart from the mark's vermilion so that a failure never reads as the brand.

The mark is the app's icon, full bleed: `apps/desktop/resources/icon.svg` (vermilion `#8A3021`, `#EE6348` and the
curve `#FFB4A1`, corners at 22.5 %) is its source. `icon.png` is it at 1024 px, from which electron-builder makes the
Mac's and Linux's icons, and `icon.ico` is Windows', 16 to 256 px; both are rendered from `icon.svg` and change with
it. The window, the tray and Home's logo (`logo.tsx`) take the same files. The website's favicon uses the same drawing.

The name beside the mark is one word set in two weights, split as the address openmotion.studio is: **OpenMotion** in
weight 650 and ink, **Studio** in 400 and `--muted` (`Wordmark` in `logo.tsx`, `.brand` on the website). In running
text the name stays plain: OpenMotionStudio.

The window has no menu bar on Windows and Linux; on a Mac the system's menu bar keeps native
commands for Quit, copy and paste in text, and minimise.

## Colour

Every colour is a custom property on `:root` in `apps/desktop/src/renderer/src/styles.css`, light and dark (the system's
choice, or the one chosen in Settings → General, set as `data-theme` on `<html>` and, by the main process, as every page's `prefers-color-scheme`, so a window opens in it from its first frame); nothing else in the stylesheet or a component names a colour.

| Token | Light | Dark | Used for |
| --- | --- | --- | --- |
| `--bg` | `#F3F1EC` | `#0F0D0B` | the ground the panels sit on (the website's surface and page) |
| `--sheet` | `#FCFCFA` | `#1A1714` | panels, cards, the dialog |
| `--s2` | `#EBE8E1` | `#2A2520` | selected, hover, the person's message, clips |
| `--line` | `#E3E0DA` | `#2F2A24` | every border and rule |
| `--raised` | `#FFFFFF` | `#2A2520` | a button's face, with `--hilite` along its top and `--lift` under it |
| `--text` | `#2A2622` | `#F1EBE0` | headings, primary buttons, the playhead |
| `--text2` | `#4A453E` | `#D3CABC` | body copy |
| `--muted` | `#69635A` | `#A89E90` | labels, times, counts |
| `--stage` | `#2A2622` | `#080706` | the ink under the film |
| `--accent` | `#C4381F` | `#FF6A4D` | Export, in the mark's vermilion |
| `--accent-edge` | `#A32D17` | `#FF8A73` | Export's edge |
| `--on-accent` | `#FBF8F2` | `#0F0D0B` | the label on Export |
| `--cobalt` | `#2B59C3` | `#8FA8FF` | where the person's attention is: marks, selection, now, focus |
| `--on-cobalt` | `#FBF8F2` | `#0F0D0B` | a label on cobalt |
| `--focus-ring` | cobalt at 50% | cobalt at 55% | the ring round a control reached by the keys |
| `--focus-halo` | cobalt at 16% | cobalt at 20% | the halo round a field in focus |
| `--good` | `#2E7D4F` | `#6CC08B` | built, done |
| `--bad` | `#B3243F` | `#FF8099` | does not build, failed |

## Type and shape

- **Inter** (variable) for everything a person reads and **JetBrains Mono** for time, paths, ids and code, both OFL and
  shipped with the app (Fontsource, imported in `main.tsx`); the system's CJK faces follow for Chinese and Japanese.
- Sizes: 11 and 12 (labels, tool steps), 13 (body), 14 (project name), 16 (card and dialog titles), 20, 26 (the
  title on Home). Times are always `mm:ss.cc` in mono (`timecode()`).
- Radius: 6 quiet buttons and icon buttons, 8 buttons and fields, 12 panels, 16 dialogs. Spacing steps by 4: 4, 8, 12, 16, 24, 32.
- Whatever a click acts on shows the hand (buttons, disclosures, checkboxes, switches, sliders and a label that toggles
  its box); a field typed into keeps the text cursor, a disabled control none, and the handles, the region tool and
  the marks lane their own (resize, crosshair, text).
- Panels sit 8 px apart on the ground, separated by a line, not a shadow; only the dialog and toasts float. The film's
  frame carries the one other shadow, on the ink. A button is paper raised by a hairline, a lit top edge and a small
  shadow, sinking a half pixel when pressed, as the website's are.

## Controls

Every control is one of four, each drawn by one rule in `styles.css`; a component sets only its layout, never another
face, edge or hover.

- **Button** (`.button`; `primary`, `accent`, `ghost`): one action, paper raised (`--raised`, `--hilite`, `--lift`),
  32 high, `--s2` on hover.
- **Quiet button** (`button.quiet`): an action at the weight of words (Import project), no edge, muted, 26 high,
  `--s2` and ink on hover.
- **Field** (text inputs, text areas, the shared `Select`, a field of parts such as Install a skill's address, a value
  only read such as the workspace folder): sunk where a button is raised, `--bg` within a `--line` edge, 32 high (40
  for a field of parts). Its edge turns `--muted` on hover, and focus or an open list is a cobalt edge with a 2 px
  `--focus-halo` round it; a field of parts (the composer, an address, a search) takes it on its whole frame. A field only read is `--text2` and answers no hover.
- **Chip** (`.chip`): a suggestion or a filter, a pill on the line 26 high, `--s2` on hover, ink once chosen.

Disabled is the same for all four: faded to 45% with no hand. Focus is one of two, both cobalt and quiet: a field's
edge and halo, or, for everything else the keys reach, a 2 px `--focus-ring` 1 px inside buttons and rows, outside other
controls. A neighbour's hover must not cover it. On solid actions the ring follows the foreground; over dark film it is white. A row in a list may also take `--s2`; nothing else
draws its own focus.

## Icons

Lucide (`lucide-react`), 2 px stroke, at 13 to 18 px. An icon-only button has an `aria-label` and a `title` naming its
key where it has one.

## The workspace

A top bar over a grid of panels (`project-view.tsx`):

- **Top bar**: Home brings Home forward without closing the editor. Beside it are the project's name (hover for its
  path, double-click to rename) and menu. The assistant's header carries the task ring. On the right are keyboard
  shortcuts (?) and a neutral group with equal emphasis for Checks and Export. Only the issue count and icon signal problems.
  The chevron offers Remotion project export. Checks and Export open separate dialogs without resizing the workspace. While an export runs, a dialog over the whole window, which nothing but Cancel closes, says on the ground
  where it saves, the picture (size, rate, length), the sound's preset and, once written, the file's size; it lists its steps (done
  with a green tick and what it took, the running one on the ground with its frames, waiting ones faint), a vermilion
  bar with the share done, the time left and the time spent; at its end it says the file and what drew it, or why it
  stopped, with Show in folder and Close. Saving a film file (.oms) shows the same dialog with its own steps (reading the
  project's files, compressing them, writing the file), how many files it holds and their size, and the dot-folders it
  left out. The MP4 dialog reuses the current technical check and shows the chosen output settings.
  The bar has no Settings button: OpenMotionStudio's settings are the app's, not the film's, and open in Home
  from Ctrl/⌘ , or from their row in the shortcuts dialog. The assistant's model menu and Voice can take the person
  directly to the relevant setup page.
- **Workspace tabs** form a segmented mode switch between the project and export controls. A single highlight
  slides to the active mode (instantly with reduced motion). A primary click only switches. Middle-click closes a mode;
  right-click or hold for 500 ms on touch to close one, others or all. Sliding cancels the hold. Tools sits outside the switch with separate close buttons for
  open modes and a Close all action. Video editor always stays open and reports preview updates
  and failures. **Tools** opens Asset library, Motions, Voice (for a film with lines or a voice), Browser, Code and
  Playbook (to draft one for an unlinked film). Linking a playbook pins it second after Video editor without switching
  modes. Its tooltip names the playbook and version. Close actions leave both pinned tabs open. Each workspace replaces
  the area beside the assistant. Tool headers start with the same name as the active tab. Use the Video editor tab or Esc to return. When space runs out, the current and pinned tabs take priority; Tools lists overflow first.
- **Agent activity** can surface a temporary tab without selecting it: browsing or recording with elapsed time,
  searching for or adding a motion, or generating narration with line progress. Visiting a tab keeps it open.
  Closing it hides that activity, not the job. A request to participate is marked **Waiting for you**.
- **Follow the agent** sits to the right of **Pick** and **Region** below the picture and starts on. It moves the
  preview, never the active workspace. For example, when the agent inspects a still from the film, the player can
  show that moment. Precise positioning requires a preview event with a target. A file change alone does not tell
  the player which frame or part of the picture changed.
- **Voice** (`voice-view.tsx`) opens a view of its own across the
  workspace beside the assistant, as the motion library does, in place of the stage, the timeline and the project
  tools (the film stays loaded and plays out of sight): its head holds its title and how many
  lines are voiced and waiting. In the middle the script read straight through, a card for each scene (its number,
  its span and Play this scene) and a row for each line in large type, with ▷ to play it in the film, its length or
  Waiting in cobalt, and @ on hover to add it to the message; the line being said is lit in cobalt while the film
  plays. At the right, always in reach, what the voice still needs (with no provider set up, the four as cards, each
  opening it in Settings; with no `<Film voice>`, Generate with agent), or a card with the film's voice, its provider
  and how its captions show. Under it, once a provider with a key is set up, Choose a voice: the providers set up as
  chips, a search, and the provider's voices (name, language and id; the film's own marked In use), each with a
  speaker that has it say the film's first line; Use this voice remembers it as Settings does and has the agent give
  the film that voice and speak its lines again, and Keys and providers opens Settings, where keys stay. Then Voice N
  lines with the characters it will speak, its progress line by line and what it did, or Every line is voiced. Asking the agent to apply a voice goes back to the picture. A film with no voice is also offered Use my own voice, which has the agent set `voice="recording:me"`.
  A film in the person's own voice (`voice-takes.tsx`) changes the view: the head counts lines recorded and to record
  and the narration's length, with All, To do and Issues; each line carries a tag (Take in green, To record in cobalt,
  Words changed and Read otherwise in the error red), a ● to record it (vermilion while it runs, with its level and
  clock) and ⋯ to open it. A line opened shows the take used as a waveform whose cuts are tinted by kind (the ends grey,
  a filler red, a pause cobalt), each cut listed with Put back, and every take with Original, Cleaned, Use this take,
  its folder and Drop. The side holds the voice, the Microphone (its device, Measure the room), Record N lines, Made
  elsewhere (Import a recording, Import clips), Cleaning (Shorten long pauses, Remove fillers, Reduce noise) and Findings, each opening its line. J and K move between lines,
  Enter opens one, R records it or stops the take, Esc drops a take running, then closes a line, then the view. On a Mac the window has no title bar (`hiddenInset`): its buttons sit over the top bar, which
  leaves them room and moves the window; Home keeps a strip at its top to move it by.
- **Assistant** down the whole left, the **stage** in the middle, the **project tools** on the right, the **timeline**
  along the bottom under the stage and the project tools. A shown panel hides from its own head (the assistant's left
  corner, the tools' right corner, the timeline's chevron) and leaves a 40 px rail in its place (the timeline its head),
  its icon and name written down it; the whole rail, or head, brings it back, and a pulsing cobalt dot on the
  assistant's rail says the agent is working.
- The **stage** is the film's height where there is room: its picture takes the film's shape with 16 px of ink around
  the frame, and its foot is the controls (previous frame, play, next frame, the time, loop, and sound on or off for a
  film with sounds; then Pick, Region and
  and Reference for a project with a reference file, as one labelled group, the film's size and rate, and full
  screen). Reference (R) splits the stage: the reference on the left, the film on the right, a hairline between, each
  contained in its half. The reference's head is its name (with more than one, a select of them, each with its length),
  its own time, its sound off or on (muted until turned on) and an × that moves it to the trash; under its picture,
  the reference's second at the film's start, typed. It follows the film's playhead, and before it starts or once it
  has ended it says so in muted words. The foot's buttons keep their size however narrow the stage
  (play stays round): a narrowing stage drops the size, then the tools' names, then the film's length. The size and rate open, upward over the picture, the usual sizes by shape with where each is used
  (landscape 16:9 at 1920×1080, 3840×2160 and 1280×720; portrait 9:16 at 1080×1920; portrait 4:5 at 1080×1350; square
  1:1 at 1080×1080) as tiles two to a row, and the rates 24, 25, 30 and 60, the film's own marked with a dot. Choosing
  changes nothing yet: a size and a rate can both be chosen, and the menu's foot says what will change (from → to) and
  what the agent will do, with Cancel and Change the film, which alone asks the agent. The agent writes it in film.tsx: a new rate keeps everything else, a frame of the same shape is scaled, and a new shape lays
  every scene out again; the scenes keep their lengths in seconds. It waits while the agent is not ready or is working.
  Full screen is the stage alone, picture and foot, with no corners; Esc or the button leaves it.
- **Project tools** switch the right panel between Outline and Assets (with its count). Expand Assets to browse the same collection
  in Asset library. Both views search and filter images, videos, audio and fonts.
- **External drops** follow the target. The assistant attaches a reference. Assets imports project media. The picture
  pauses and prepares a placement request with the imported asset and a mark. Other areas keep the reference action.
  Highlight a recognized image or video under a single visual file and offer **Replace asset**, **Add as new** or
  **Cancel** before importing. Replacement targets the selected element, not every use of the file. If the target is
  unknown, keep the position without guessing an element. No drop sends a message or edits the film on its own.
- The assistant's width (280 to 560 px) and the right panel's (280 to 480 px) are dragged at their edges, and the
  timeline's height (120 to 420 px) at its top: the handles sit in the gaps between the panels and take the arrow keys
  too. The stage takes the height the timeline leaves, and keeps 200 px in a short window, where the timeline gives way. The timeline folds to its head, and the
  stage then takes the rest; `layout.tsx` keeps the sizes in that window's session-local storage.
- The timeline (`timeline.tsx`) is a head (its zoom, fit, follow and fold), a ruler, a Scenes lane for a film of scenes (each scene a block named by its title over a strip of its frames, as many
  40 px frames as its width holds, each the nearest in time; until they are made, the title alone; a triangle by the
  lane's name, its reason on hover, when they could not be made; the
  one under the playhead inked, its lines on hover; a selected scene ringed in cobalt, the scene of a selected layer
  ringed thinly), while the Reference view is on a Reference lane (the reference's span under the film's time, as a
  sound's band with its waveform, a cobalt tick at each of its cuts; a click seeks to its start), the Marks lane (a flag for each mark, a cobalt band for a stretch, dragged out along the lane; empty,
  it says so in muted words, and it tints on hover), for a film with sounds a Sound row (each sound a cobalt-tinted
  band from where it starts for as long as it plays, its file's name in mono over its waveform, filled cobalt on a
  decibel scale through its volume and fades; overlapping sounds on rows of their own, named once; a file that will
  not read dashed in `--bad`; a click seeks to it), a Lines row for a film that says anything (each line a sheet band
  while it is said, its words in it; the one being said inked, a selected one cobalt; a click selects it and seeks),
  a Layers group with names inside dashed spans on 26 px rows, each span taking the first free row in start order (selected, solid cobalt on a cobalt
  tint; changed by the last turn, a green ring on a green tint) and the playhead through them. The check's issues are small triangles on the ruler
  (`--bad` for an error, muted for a warning), and the moment under the pointer is an ink label on it
  with its scene. Ctrl and the wheel zoom about the pointer (1× to 32×); a playhead out of view is a chip at the edge
  it went past.
- Pick and Region mark the frame on screen: turning one on pauses the film, and so does pointing at the picture with
  one on while the film plays.
- A mark being made is a dashed cobalt box with its number, and beside it a floating sheet that asks what should change
  there: below the mark, else above, right or left, kept inside the stage, and where no side has room, wherever it
  covers least of the mark. For a picked element the sheet also holds its properties — its words when it holds nothing
  else, size, weight and colour when it has words, its fill where one is drawn, and its opacity — each change shown on the
  picture at once. With a change made, its actions are Add to message and Apply, which sends it to the agent now;
  Cancel puts the picture back. A mark's row in the composer counts its changes. A mark in hand in the composer is drawn lit
  (thicker, with a soft cobalt halo) on the picture and the timeline.
- The stage draws the film's frame contained and centred on ink with a shadow, and is edged by a hairline (`--line`) so
  that its ink stays apart from the dark ground.
- Keys, grouped in one table (`SHORTCUTS` in `project-view.tsx`) that ? lists in a dialog: Space or K plays, ← → step
  a frame (Shift, a second), ↑ ↓ go to the previous or next scene, Home and End to the start and end; C cycles Pick,
  Region and off, Esc lets a mark go, then puts the tool down, then clears the selection;
  + − zoom the timeline and Shift+Z fits it; [ and ] show or hide the assistant and the project tools, `\` folds the
  timeline, F focuses the film. No key acts while the person types or a dialog is open.
- A layer played alone is identified in a dark pill over the stage's top, with a way back to every layer.
- A control's tip is its `data-tip`, with its key in `data-key`: one layer over everything (`tooltip.tsx`) shows it
  after a short rest, below the control or above where there is no room. Native `title` is kept for text that is cut
  short (a path, a mark's moment).
- A passing message is a toast (`toast.tsx`): one at a time, over the window's top centre, never in the page's flow. It
  slides a little down as it fades in (180 ms) and back up as it fades out, only fading where less motion is asked for.
  One that only reports ("Settings saved.", 2.5 s; a test's or a save's result in a summary line, 4–6 s; an export's
  result, 8 s, with Show in folder) leaves by itself, paused while the pointer or focus is on it; one that needs the
  person (an error, settings changed in another window with Reload) stays until dismissed. What lasts stays in the page
  instead: a list that could not load, a warning about the machine. The update notice is not one: it keeps its corner
  until answered.

## Home

Home (`home.tsx`) is a header (the icon and **OpenMotionStudio**, the language as 中文 or EN that switches to the
other, and the theme as one icon that turns it over — a moon in light, a sun in dark; Settings keeps Follow system
for both; a new film is made from the prompt below, a playbook, or Ctrl/⌘ N), a 176 px navigation rail (Home, My projects, Playbooks, each with
its icon; at its foot, apart from them, Settings' sections under a small Settings heading, each with its icon, and
Help, which lists the
shortcuts) and the content.

- **My projects in the sidebar** lists open editors, background work, requests for input and unseen background
  results. The chevron collapses the list. It disappears when the list is empty, while My projects still opens the
  library. Selecting a title opens or focuses its editor. Activity changes do not reorder the titles.
- **Settings on Home** are Home's pages: a section chosen in the sidebar shows in Home's content under its own
  heading, lined up with Home's other pages, with no page or back button of its own. Opened from something the
  person was doing (a setup step, the prompt's setup strip, Ctrl/⌘ ,), it has a back arrow to it, and the page beneath
  keeps its state. Leaving a form with unsaved edits asks first. An editor never hosts a second Settings page.
- **Loading** follows each page's layout. Home keeps the heading, composer, shortcuts and recent projects in place;
  My projects and Playbooks use their own card grids. A project window never opens on a placeholder for Home.
- **Home** asks what the person wants to make next, over a prompt shaped as the editor's composer: the files that go
  with the words as chips above them (picked with **+**, dropped or pasted: videos, images, fonts and sounds, up to eight), the
  field for the film in their own words, and a bar under it. On the bar's left, **+** and three pills that each read
  *any* until picked: the length (15 s to 2 min), the frame (16:9, 9:16, 1:1) and the language of the film's words
  (each by its own name); on its right the editor's agent chip and menu (every coding agent and model service, each
  with its models, and a coding agent's effort), and the arrow that starts it; with no assistant connected, a setup strip inside the
  prompt says to choose a creative assistant first and that the words will wait, with **Use {agent}** when a coding
  agent was found that needs signing in or updating, **Add an API key** (the first choice when none was found) and,
  when none was found, **Use a coding agent**. The prompt is at most 840px wide and its field grows with the words,
  never by a handle; the header carries no version (it is on Settings' General page). Under the prompt, three
  starts on the left, each a kind of film by its mark (a knowledge explainer, a product launch, a financial analysis),
  each filling the field with a sentence whose `[blanks]` hold examples (a financial analysis of SpaceX for 2025), so
  it runs untouched: tinted in the field, the first chosen, Tab and Shift+Tab going from one to the next, a line under
  the field saying so, and a blank left as it was sent as its words without the brackets (brackets the person typed
  are theirs and kept); on the right **Start with an empty
  film** (a project with its starter scene and nothing asked, Ctrl/⌘ N) and **Import project**: a film the person
  already has, as a project folder or an `.oms` an agent packed (ADR 0019). Enter sends it, Shift+Enter is a new line,
  `/` goes to it. It creates a project named from the words' first line, attaches the files as references, and opens
  the project in its own editor; the words, with a line for each pill picked (`时长：30 秒 · 画幅：9:16 竖屏`, in the Studio's language), are the
  chosen agent's first message and the project's agent from then on, sent with the files as soon as the agent and the
  film are ready; with no assistant connected they wait in the composer, the files in its tray. The field keeps them
  until the project exists.
  Home is one screen, with nothing to scroll from about 1280 × 800 up. With no projects it is the title and the
  composer alone, a little above the middle. With projects, Continue creating closes it: one row with open and background
  projects first (one that needs the person, then one at work, then the rest, each with its state on its card), then those opened last, four where the width holds them and fewer as it narrows (never a second row), with All projects at
  its right, the row at most 1040px wide; the title sits near the top, at a fixed distance above the composer. Playbooks are on
  their own page. A card's menu opens where it fits: above its button near the bottom of the page, rightward near its
  left edge.
- **My projects** is every project in the library. Its tools sit at the right of its title, on the same row (wrapping
  under it when the window is narrow): a search (`/` goes to it, Escape clears it; it widens while used), a sort (recently opened,
  recently modified, name), then Group by playbook, on by default once any project came from a playbook. Grouped, each playbook is a heading over its own grid (films from none last); the heading
  opens the playbook's page. The grid loses a column at a time as the window narrows. A card is the project's cover (a still of its film from `.oms/cover.jpg`, drawn whole
  on the stage's dark, so a portrait or square film is not cropped; else its initials), its name and when it was last opened. The cover, the sidebar's vertical line and the assistant header share a 13 px status ring:
  grey for editing, blue for work (filling with progress or turning when unknown), pulsing amber for attention, green for
  completion, red for failure and dashed grey for a stopped task. Reduced motion disables spinning and pulsing. Hover and screen readers give the status and any
  percentage. The caption describes the task in place of the last opening time. A
  running task with progress also draws a line along the cover's foot. The card itself opens or restores the editor; there is no
  second opening action. The ⋯ menu shows the folder or removes the listing without deleting files. Removal requires
  closing the editor and finishing its tasks first. A project whose folder is gone
  stays in the list, marked, with Locate project folder.
- **The playbook library** (制作手册 in Chinese) has its tools at the right of its title as My projects does: a search
  over both tabs' names and summaries, the two tabs on a segmented switch, **My playbooks** (first once the person has
  any) and **Discover**, each with its count, and Import a playbook (whose playbook then shows under My playbooks). Both are grids of cards that lose a
  column at a time. One of My playbooks is its cover, its name, its version and how many films and lessons it has, and
  **New film**; with none, a line saying how one becomes the person's. Discover's cards are the built-in playbooks and
  openmotion.studio's, each its cover, name and summary, tagged Built in on the sheet or openmotion.studio in cobalt.
- **A playbook's page**, the same for every playbook, opens with its example on the stage at the left, about three
  fifths of the width, as the editor plays a film (on ink, play, its sound, on at first and switched off and on beside
  play, a seek, `mm:ss.cc`), paused until the person clicks the picture or presses Play; its cover stands in while it
  builds, and where it does not build or draw, with why in a line on the picture. A line under the picture says when
  the example is a film made from the playbook, or plays without what the playbook leaves to each film (named by
  folder). At the right: where it comes from (an eyebrow), its name, summary, its facts in a row (version, length,
  films, lessons), what it needs, a newer version with Update, then **New film** (or **Use this playbook**) and
  Share…, and for one of My playbooks, Use this frame as the cover and Choose a cover picture… under them. Below, a
  segmented switch of tabs: Method (its chapters in a list on the left, a yellow dot (`--changed`) on each changed
  since the playbook's last version, the chosen one set as text on the right with Show changes, its lines removed on
  a red wash and added on a green one, and Edit; Lessons newest first, with a change dot, status and actions to promote
  or ignore a new lesson), Films (cover, name, starting version, Set as the example, Use its cover and Open),
  Versions and Files (each with its size, then what each film
  brings itself and what the playbook needs). A built-in playbook shows Method and Files; a catalog playbook not yet
  downloaded shows its poster and no tabs.
- **In the editor**, Playbook takes the workspace beside the assistant, replacing the picture rather than adding a
  side panel. A dot marks changes since the last visit. The header shows Playbook followed by the linked name and version, with **Update
  the playbook** for an assistant review and a menu for the example, cover, sharing and saving a new playbook.
  An unlinked film gets one invitation to draft a playbook after verification or export, whichever comes first.
  - **Overview** pairs a paused example with its actual playback details, summary and a way into the method. Show
    preparation, rules, earlier films and film notes only where present. Missing setup links to Settings.
  - **Production method** scrolls as one document. The active chapter follows the scroll; the chapter list becomes a
    selector in a narrow workspace. Editing and comparison belong to each chapter. Quoting a chapter or selection
    adds a removable, expandable excerpt to the composer. The checklist shows findings, not editable checkboxes.
  - **Lessons** counts pending decisions in the navigation. Its filters separate pending, adopted and ignored lessons;
    a film name is shown only where recorded. **Related films** uses covers to open a preview, separate from opening a
    project. **Version history** groups changes by version and compares chapters inline before a restore.
- **Playbook cards** show the playbook's cover (`cover.jpg` in its folder, a frame of its film) without a play badge and play nothing; its
  page plays an example from source, never a recording. A film selected as the example need not be the starting files. Using a built-in
  or catalog playbook copies it into a fresh workspace project; repeated names get numeric suffixes. A playbook's film
  words are the film's and are not translated.
- **The first run**, with nothing in the library, is three steps (appearance, where films are saved, and a creative
  assistant), with Explore playbooks first always beside Continue.

While the library is read, Home draws its blocks (the title, the prompt, four cards) as quiet shimmering shapes, so
nothing jumps when it arrives.

Home never turns into an editor ([ADR 0068](adr/0068-home-and-project-editors-have-separate-windows.md)). Closing
Home hides it without closing editors. The first close explains how to return. Launching the app again without a file
or choosing Home in the tray restores it. The tray also opens individual projects and offers Quit. Quit asks before
stopping active work.

Closing an editor with running work explains that the task continues and where to find it again. This reminder can
be dismissed for future closes. A pending question or approval always gets its own warning: the task will wait, not
proceed. Closing an idle editor needs no task warning. Unsaved composer text, an unfinished queue edit or an unsaved
conversation can keep the editor open; a saved queue alone does not.
When a background task finishes or fails after its editor closed, its result remains under My projects until the
person opens it again or quits the app. The tray lists each project's title, state and any progress. A request,
completion or failure outside the focused editor can show a system notification. Only clicking it raises the editor.

## Motion

Motion says where something came from and stays out of the film's way: a Home page, a playbook opened, Settings and
an editor come in with a 0.2 s rise (6 px, fading in); a card lifts 2 px with a soft shadow (`--lift-shadow`) under the
pointer and its cover leans in to 103 %. Nothing moves on
the film's own picture, and with reduced motion nothing animates or plays by itself.

## Settings

Settings (`settings.tsx`) lives in Home. Its five sections (General, Assistants, Voice, MCP Tools, Skills:
[ADR 0067](adr/0067-settings-is-organised-by-what-the-person-comes-to-do.md)) stay expanded at the foot of Home's
sidebar. General's choices (theme, language, launch at login) save as they are made and reach
every window, with no toast for a success (only a failure is shown), and launch at login is listed only where the
build supports it; a choice that applies at once is a switch, ink when on, its off track dark enough to read as a
control. Every page opens with one title (`.page-title`, 28px in Home). A service, agent or plugin in a list shows its state as a tag
(green Ready, red for something to fix, quiet for not set up) with only its model or version in mono beside the name; a neutral tag is a tint of the ink, so it stays visible on a row shaded under the pointer. A group's
heading carries its note beside it on the same line.
Assistants lists the coding agents on this computer, then the model services. **Add an assistant** opens a 720px dialog,
closed from its corner, with the agents not yet added, each with Add, and the service tiles three to a row, as on a service's page (a maker the
person already has says Added); adding an agent opens its page. A plugin, or a model service, is removed at the foot of its own page, a
quiet red **Remove from the Studio** beside a note whose middle sentence, in bold, says the program on the computer (or
the account) is kept. The Add dialog's service tiles are none chosen until the person picks one (a picked tile
is cobalt); saving a key tests the connection at once and says how it went under the form, never in a toast. A coding
agent's page opens with its mark, its name over what it is, and its state as a tag; not ready yet, it is three numbered
steps (install or update, sign in, come back), each a title over a note with its action as a button, and the Studio
checks again by itself when its window regains focus; once a check made from the page answers, the last step says what it found (not found yet, not signed in yet, still the old version). A field a save needs (a model service's or a voice's key until one is stored, an MCP server's name and address) is said empty under it in the Studio's language, its edge in `--bad`, the first one focused, never in the browser's bubble. A voice's and a saved model service's page are headed as an agent's: mark, name over what it is, state as a tag; Settings' microphone card is headed as its groups are, not as an eyebrow. Voice lists the services before the person's own voices, then **Add a voice service** when the catalogue offers one
not added. MCP Tools is the MCP servers' page; adding a server and pasting a configuration are pages of their own, each under its title (Add an MCP server, Paste a configuration, or the server's name) with the way back to MCP Tools above it. An installed server that cannot connect says why as a red tag (Needs its key, Needs a sign-in); a server is removed at the foot of its page like a plugin, and leaving its form with edits asks first. Save on an assistant, model service, voice service or MCP server returns to the previous page on success. Reopen a newly saved server to manage its tools. Failed saves keep the form and its edits open. Skills puts Install a skill between search and the My skills and Discover tabs. Both tabs show skills as cards. Updates keeps the installed version, the check or
download result and the next action together in one quiet card, with automatic checks as a switch below it. A provider's form is saved explicitly; leaving it with edits holds the click and offers Save and continue,
Discard changes or Keep editing. A change made in another window is announced, never applied over the person's input.
Workspace shows the default folder (the operating system's Documents folder plus `OpenMotionStudio`); Change folder
saves a new location for future projects without moving existing ones. Diagnostics opens the app's local logs folder.

Every pick list is the shared `Select` (`select.tsx`): a combobox whose popup is portalled to the body so no panel
clips it, with a native select's keys, or an input with suggestions where any value is allowed (a model, a voice).

## Language

The interface is English or Chinese (Settings → General, following the system by default). English is the source:
each message is looked up by its English text in `src/shared/translations.ts`. A film, a project's or a motion's
names, a model's reply and every identifier (a model, a path, a key's name) are never translated. In Chinese, an
English error the Studio has no translation for is summarized, with its exact text one click away.

The Chinese keeps one word for each thing: an editable project is 作品, its folder is 作品文件夹, its shareable archive is 作品文件, a film (`film.tsx`) is 视频, the workspace is
工作空间, a playbook is 制作手册, a motion is 动效, and an agent stays Agent.

Home's cards, the open-project list and the editor header show a small muted **Untitled** (未命名) badge beside a
provisional label, alone if the label is empty. A confirmed title has no badge. Projects with neither a title nor
provisional state keep their folder name. The badge is never part of the text being edited.

The project's menu is about this project alone, each row led by its icon, under the film's title:
Rename… (the film's title, `film.md`'s first heading, also by a double-click on the title;
emptied, the film is untitled), Rename folder… (refused while a task runs; the editor comes back on the renamed folder
where it was), Duplicate as a new project (a copy beside it without
the Studio's state, which opens in another editor) and Version history (a dialog of automatic checkpoints for turns that changed source files).
Below a rule, Show in folder over the folder's path, written out and wrapping. The Home icon beside the title brings
Home forward. Minimising or closing an editor, changing pages or focusing another Studio window stops playback,
not agents or exports. Switching to another application leaves playback alone.

## The panels

- **Assistant** (`assistant.tsx`, `activity.ts`): the person's words in a bubble, the agent's as Markdown (`markdown.tsx`:
  drawn as React elements, never as HTML). A turn's work is one framed block: one muted line at 11 px ("How it got
  there · read 2 files · edited 1 file · checked twice · 1 failed", or "Now: …" with a spinner while it runs), red only
  when its last call failed, and its steps under it, below a hairline and aligned with the line's mark and words: each
  tool call (files named in the project), marked once done by what its tool does (a file read or written, a search, a
  command, the web, a still, a voice, a check, a plan, an export; a spanner for any other) in `--muted`, a spinner while
  it runs and a `--bad` cross when it failed, and, as Markdown at 12 px, what the agent said between them (nothing for
  an empty text between two calls). It is open while
  the turn runs and folds when it ends, unless the person opened or folded it. What the agent said after its last call is its answer, under the block. Stills sit under the work as one row of
  four small thumbnails; more than four show three and a count of the rest, which opens them all (and Fewer folds them
  again); clicking one seeks the stage to its moment and opens it large on a dimmed ground (Esc closes). The last three
  turns are drawn whole, and under each of the person's messages, at its right in 11 px `--muted`, the time it was sent
  (with its date on another day) and a copy icon; earlier ones wait behind a "Show N earlier turns" button and come in above when the log is scrolled to its top. A turn's end is its footer, unframed under a
  hairline: one line (a mark, a green tick for done, a `--bad` cross for failed, a muted square for stopped, the only
  colour; Done, Stopped or Failed; its tokens, the parts on hover; the files it changed; its last check's
  result; the film's new length) with Go back to before this (the last turn's) and Copy (its answer) as quiet buttons
  at its right, and what changed under it folded into one muted line ("Changed 3 scenes · 5 layers · 12 lines", a
  chevron before it) that opens onto small pills, each selecting what it names (a removed one struck through; past
  thirty, a count of the rest); for turns run while the project is open. While a turn runs, the conversation ends unframed in the agent's plan when it reported one (a sheet
  card: "The plan", how many steps are done in mono, its title, and each step with its mark: a green tick done, a
  cobalt ring under way and in ink at 500, a hollow ring to do, `--bad` with a warning blocked, a dash and struck
  through skipped), a later plan replacing it whole; then one line of what the agent is doing, the busy mark before
  it (three dots in the colour of the words beside them hop in a wave, gather into the middle one, which turns from a circle to the eased square and
  back, and part again, every move slow, fast, slow, 3.6 s a round; three still dots under reduced motion; the same mark
  on the work's line and on a step under way), from what
  it last reported (Writing while its words stream, the summary of the call under way, else the plan's
  step under way, else Thinking) and the clock at its right; hung under it by a hairline, while an agent that streams
  its thoughts (an ACP agent) is thinking, its newest five lines in muted italics, the oldest fading once they are
  clipped, gone once it speaks or calls a tool and kept nowhere; and a red Stop square sits inside a rounded outline in the composer. When the
  turn ends its plan folds into the turn as a framed line like its work
  ("The plan · title · 2 of 4 done", the steps behind it), and a turn without one shows no checklist. A divider (a
  context compacted, a session recovered, an agent switched, a reset) is a hairline across the log with what the
  person was told in muted 11 px in its middle. A question the agent asks with
  answers takes the composer's place as a floating sheet with an ink edge, the conversation dimmed to 45% behind it:
  the question, each answer as a row (the first marked Recommended in green), and a dashed "Something else…" that
  brings the composer back; in the conversation it is a dashed card, "Answer below" until answered, then "Answered:"
  and the answer. A failed turn is a sheet card with a `--bad` edge: what went wrong and, on the last turn only, what to
  do (Open Models, or Sign in, or Change the cap, primary; Use another agent; Try again while the message is back in
  the box, which the card says). An empty conversation is "What should this film do?", four start cards in two
  columns (Explain an idea and Introduce something start a message; Start from a look opens the motion library;
  Write a brief, which opens the brief under them), and a line on pointing at the picture (C, a drag on the Marks
  row, @). What an outside agent asks leave to do is a sheet card with
  a `--bad` edge: its title, the command or paths in mono, its reason, and its answers on one row: Allow once, the
  primary, with an arrow that opens what the card allows for this session above it (all commands, this tool, this
  site, worded on the item, the same for every agent: [ADR 0062](adr/0062-every-agent-asks-leave-the-same-way.md)),
  then Deny; a card whose answers are worded for it
  (a Blender scene, a playbook) shows each, the first primary and only the longest wrapping inside its button; once answered, the answer in muted words.
- **The message queue** sits above the composer. Its header shows the count, folds the list and pauses or resumes
  sending with a borderless Pause or Resume icon. Each pending message can be sent now, edited, dragged into
  order, moved to the front or removed. An arrow never interrupts a turn: interruption uses an explicit text button. While a turn runs,
  an empty composer shows only Stop on the right. With text, marks or attachments, a split Send button appears
  beside Stop. Its main action defaults to **Queue message**. The arrow menu also offers **Stop and send** and, for plain text where supported,
  **Add to this turn**. A choice applies to one submission; it does not itself send. An accepted addition appears
  within the same plan and turn.
- **The composer.** Items the last turn changed are ringed in green in the outline and the timeline for four seconds, and
  the stage says the agent is working in a dark pill over its top left. The composer grows with its text up to 180px; Enter
  sends, Shift+Enter breaks the line, ↑ on its first line goes to the text's start and from there back through the
  messages of the conversation the person sent, and ↓ on its last goes to its end and from there forward to what they
  were writing. After a successful reply without a question, the empty composer shows the agent's `suggest_next` or a local suggestion
  in `--muted` with a Tab key at its right. Tab or → takes it in to be read and sent (Escape sets it aside; the latest suggestion
  survives reopening the project until the next turn); + and @ at its start (+ opens, upward, Add reference files, From the assets and From the motion library; external files added through the assistant and pasted screenshots join the reference library, not media/), and at its end its agent as a quiet chip beside the send controls.
  The assistant's head is hide, then the context
  meter (a 36 px bar, muted, `--accent` from four fifths full, and the tokens used over the model's window in mono; the
  exact count on hover), shown only where the agent says its window, kept until the next turn reports one or the
  agent is reset or switched, or a divider says it was compacted; then Compress, for an agent that compacts
  on request, once the conversation has a message (a fold icon, its tooltip saying a summary takes the place of the
  older turns in what the agent reads and the conversation here stays whole; while it runs the progress card says
  Compressing the conversation, and its turn ends as any turn, with its divider); then the project's tokens,
  then Reset as an icon (a list restarting), its tooltip saying the agent starts afresh, remembering nothing said above,
  and the conversation here stays; it asks no confirmation, since nothing is lost, and waits while a turn runs or when
  the conversation's last word is already a reset. The conversation stays in the log, a `reset` divider under it as the
  other dividers are drawn. What was done to the film is in Version history; this is what was said. The chip leads with the mark of the
  agent or model service in use, a dot on its corner only when it cannot run (`--bad` signed out, too old or no key,
  hollow not installed), or a hollow dot alone when there is none yet; then the built-in agent's model, or the person's
  own agent with the model chosen for it by its name in the agent's list ("Claude Code · Opus 5.5" for `opus`; ADR 0008), the rest on hover. It opens a menu upward,
  as @ does, in two levels (`docs/tech/model-services.md`): the local agents and the model services under their own
  names, the one in use with a green check, then an entry's models and effort. Until the project's agent is known it says so, and nothing sends.
- **Outline** (`outline.tsx`): the scene count and length with Collapse all / Expand all; the film's own layers folded
  in a dashed group; then each scene as one row on the playhead's rail (a frame from the timeline's stills, its first
  line, its number, start and length; a fold at its end), its layers under it topmost first by name, and the rest of
  its lines as quotes. The rail's node is hollow before a scene, filled after, filled and ringed while it plays, and the
  line fills as far into the scene as the playhead is. The scene the playhead enters opens and the one it leaves closes,
  unless the person folded or opened it; selecting something elsewhere opens its scene. Actions sit on a row's end
  on hover or focus, in the row's own colour with its text fading under them and muted until pointed at: Play (▷)
  and Ask on a scene, Solo (▷ in a square, playing the layer alone) and Ask on a layer, Ask on a line, and on each
  Show its code (</>), which opens film.tsx in Code at the lines that write it; Ask is @, as in the composer,
  since it adds the row to the message. A layer hovered here or on the
  timeline is lit in both, and its declared box drawn dashed on a cobalt tint on the picture while its scene is on screen.
- **Motions** (`motion-library.tsx`, 动效库 in Chinese): a view of its own across the workspace beside the assistant,
  in place of the stage, the timeline and the project tools (the film stays loaded out of sight).
  Its head holds its title, a search and a line
  on what a motion is; under it the tags more than one motion shares, as chips (All, and one at a time). Then a grid
  of large posters, at least 220 px each: the project's motions first, marked In use or In this project, then
  motionhub's whole catalogue with how many the words and the tag leave; a poster pointed at for a moment plays its
  reel when the reel is a video. A motion opened shows in a drawer at the right (Esc closes it first): its reel, its
  id and version, what it is and what it is for, its tags, and for one the project holds its colour tokens as
  swatches, its components with their previews and its MOTION.md; at its foot Apply to the video, Add only for one
  the project does not hold, and Remove for one from the hub the film does not use (asked first; its folder and its
  line in the lock go). Apply asks first, then takes the motion if the project does not hold it, goes back to the
  picture and asks the agent to restyle the film with it (`applyRequest`), keeping its words, scenes, order and timing.
- **Code** (`code-view.tsx`): the project's files as a tree (folders first; motions/, media/ and voice/ start folded),
  beside a read-only file or the model viewer for a `.glb`. The film stays loaded out of sight. Anything
  else opens in its own program, a `.blend` as Open in Blender, a failure to open it shown above the tree with Show in folder beside it (on
  Windows a script or a program is never opened, since Windows would run it). A file the
  Studio recognises carries its Lucide icon and a quiet label at the row's end: Blender source (`.blend`, Shapes),
  Blender script (a `.py` under blender/, FileCode), 3D model (`.glb`, Box) and Clip (a video, Clapperboard). On hover
  or focus a row shows its actions as small icon buttons: Add to your message (@, a model or a clip), Open in your
  editor (a Blender script) and Show in folder (every file). The intermediates the Studio manages in `.oms/jobs/` are
  folded away; when there are some, a link under the note shows every file, with them, and folds them away again. A
  person's file is never folded away by its name or extension, `previews/` included. The code is read-only, on the panels' paper rather than the stage's ink. The same header as Voice and Browser spans the tree and viewer for both code and models. For code it shows the path and
  line count, Add lines (the lines selected, as a reference `film.tsx:3-5` with their text),
  Copy, and Open in your editor; a line under the head says the assistant writes the code. Line numbers stay at the
  left; syntax is coloured by sugar-high in the Studio's own few colours (cobalt keywords, green strings, muted signs
  and comments), and the lines asked for from the outline are lit in cobalt and brought to the middle. What is shown
  is read again when the film is rebuilt or the window comes back. A GLB whose Blender scene changed after it was
  exported says Outdated in ink, in place of its label, its whole sentence on hover.
- **Model viewer** (`ModelView` in `code-view.tsx`): a `.glb` beside the file tree, in the code view's head (its path, its
  size in metres and its meshes, materials and animations, Add to your message, Show in folder), on the stage's ink
  below. The model turns slowly, framed whole from a little above, until the person drags it (orbit, scroll to zoom).
  The line under the head says where it was exported from (`Exported from blender/scene.blend`), that its source is
  unknown, or, in ink at 500, `Outdated: blender/scene.blend changed after this export`, followed, while MCP for Blender
  is on, by a link that puts a request to export it again in the composer, for the person to read and send. "Loading
  parts/scene.glb…" sits muted at the stage's foot while it loads; a load that fails is a callout naming the file.
- **Assets** keeps quick actions beside the picture. Click for a large preview, play a sound or add a file to the
  message. Dragging a project asset to the composer refers to the existing file; dropping it on the picture also
  marks where to use it. Neither copies it again. Pick a recognized image or video to view its original or choose
  a replacement. A replacement picker takes one compatible asset, not a batch.
- **Asset library** has grid and list views. Filter by usage and sort by recent imports, name or size. One click
  selects an item for inspection, a double click previews it. Use checkmarks or Ctrl/⌘ to select multiple files,
  Shift for a range and Ctrl/⌘ A for visible results. Arrow keys move, Space previews or plays, Escape closes the
  preview. Attach the selection to a message or confirm moving unused items to the system trash. In-use files stay
  put. Renaming one unused file preserves its extension.
  - Show transparency on a checkerboard with zoom and fit controls. A clip has a frame preview and a player with
    transport controls. Audio shows its waveform; fonts have editable sample text and size.
  - Usage locations are links to observed pictures or declared sound times. A file can be in use without a known
    moment. Never show a guessed range or treat an unsampled scene as proof that a file is unused.
- **Voice** (Settings) opens with **My voice**: a row a voice the person keeps, its source as a tag (Recording green,
  Clone cobalt, AI voice grey), the voice in mono with its provider, a note field, Hear, Make default (or the Default
  mark) and Remove (a clone: Forget, which deletes it at its provider; one not yet heard says by when); then Clone a
  voice and Delete everything about my voice, the Samples (a row each: its date and length, Hear, Save a copy,
  Delete), the Microphone card as in the Voice view, then the providers' list. A voice is starred into My voice from a
  provider's page or the Voice view's picker, which lists My voice above the provider's voices. **Clone a voice** is a
  dialog of five numbered steps, one shown at a time with Back and Next: where (the providers that clone, each with
  what a clone costs; one not set up greyed), whose voice and the consent checkbox, the sample (the passage in a quote
  bar, the consent first in bold; Record with a level meter, or Choose a file), what leaves the computer (a name and
  Reduce noise, then Clone), and Hear it (Forget it, Hear it, Keep).
- **Assistants and Voice** (Settings): each a list, then a page for one; Assistants' list is two groups under small
  headings, coding agents then model services. The list is one sheet
  of rows, each with its mark, its name, what it runs on or why it cannot, a dot (green ready, `--bad` not signed in,
  too old or needing a model, hollow not installed or not set up) and a chevron; nothing in it is selected, a row only
  shades under the pointer. A row opens that service's own page, with the way back to the list 16px above its heading,
  apart enough that the heading reads as the page's own (leaving with edits asks first, as everywhere in Settings); choosing a service tile in **Add an assistant** opens a page that
  starts from that service. A deep link (the agent menu's Set up, a setup step) opens on that page, with the way back to
  the list. A page opens at its top; the way back (also Esc or Cmd/Ctrl+[, unless a dialog or menu is open) returns
  the list scrolled where the person left it. On a model
  service's page the key field says it is sealed in the keychain and never shown again, and **Test connection** makes
  one call as the form stands (the typed key, else the stored one) and says whether the model answered and called a
  tool, and how fast. A coding agent's page (ADR 0008) says what it is and offers the one action that fixes its state
  (Install or Update, a link to the vendor's page; Sign in, through the agent itself) beside Check again. A voice
  provider's page (ADR 0012) gives its steps to a key and a link to the page, the
  key (List voices waits for it, its field saying so) and its settings (Azure's region, MiniMax's region as Mainland China or International buttons, its key page following it, and optional group id, a model), its voices to search once listed,
  and Hear it, which speaks a sentence in the voice chosen. Save keeps that voice id with the provider and closes
  Settings; the Voice panel, which stays open under it, reads the providers again and shows the saved choice.
  When Voice is opened for a film with no voice selected but a provider set up, the panel offers **Voice settings**
  to open that provider in Settings, under Voice, and **Generate with agent** to apply the saved voice (or choose a suitable one when
  none was selected) and synthesize the narration through the project's current agent. Generation requires a connected,
  idle agent and opens the assistant.


## Exploration and recovery

The tabs select one panel, keeping the picture large as capabilities grow. A selected layer has a cobalt
dashed declared-bounds box, distinct from solid picture marks. References are small paper cards with a cobalt edge,
a type label and a time where applicable; clicking locates without sending. The selection's card is dashed and labelled
Selected. File attachments show a thumbnail or type icon, filename, format, duration when available and size. Click to preview; × detaches without removing the project file. Other references and marks each use one line: a reference its kind,
its name cut short and its time; a mark its number, its time over what it is in small muted type, and the field for
its note taking the rest of the line (drawn while empty, borderless once written until hovered or focused); a line's
remove shows with its hover or focus. References
and marks share one tray over the composer, headed "With the next message" and their count, and Send then reads
"Send 3". The composer's foot has + (attach reference files or choose existing assets and motions) and @ (the
picker; typing @ at a word's start opens it too): a sheet over the composer, its picks in groups (Scenes, Layers,
Lines, Assets, Motions, References) with where each is in muted mono, the first five of each until something is typed, then
every pick whose words or place hold what was typed; ↑↓ move, Enter or Tab adds, Esc closes, and the @ and what
followed it leave the draft. Typing / at a word's start opens the same sheet on the person's skills (ADR 0065), each
with its description in muted mono; a pick becomes a chip in a row above the tray, its name in mono after a / and an ×,
at most three, kept for the conversation; a chip whose skill is gone is drawn in the error colour with its reason. A
message that named or dropped a skill says so in a muted line under it. A sent message shows each mark with a thumbnail of the frame the model saw. The timeline adds quiet dashed layer
spans and fit/zoom controls. A panel hides from its head and comes back from its rail, and F enters or leaves focus mode. On compact windows the project tools start folded, can be reopened explicitly,
and return to their saved visibility on a wider window.

Version history opens a wide dialog. Its dated timeline selects a change, with the request, affected paths and
Before/After playback beside it. Restore follows the displayed side; its confirmation lists the net changes and
explains what happens to the conversation. Checks distinguish blockers from structural warnings;
no passing sample is labelled as proof of complete visual correctness. Export's native modal keeps resolution, frame
rate and quality in view. More settings cover the codec, sound, loudness and subtitle delivery. Show the resulting
dimensions, frame rate, unchanged duration and estimated file size before the vermilion save action. A size estimate
is not a guarantee; the finished export reports the actual size.

Home introduces three starting-point cards in the same paper/ink palette. The assistant's brief is a compact
optional form that prepares a message. Asset cards show real local images or a font icon, with an explicit message
action. Empty, loading, missing-media and error states use explanatory text and a next action. Motion-reel dialogs
play locally cached MP4 footage or a sandboxed catalogue HTML player. New modal workflows contain keyboard focus and restore it to the invoking control;
reduced-motion preferences disable decorative card movement.
