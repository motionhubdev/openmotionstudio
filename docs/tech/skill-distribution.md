# Skills distribution and the official catalog

> **Status:** Current · **Updated:** 2026-12-20

How do public packages reach Studio and external agents, and how do they differ from built-in actions?

## Sources and runtimes

The root [skills directory](../../skills/README.md), referenced by `skills.sh.json`, is the source of **public packages**. Each folder has a standard `SKILL.md` whose name matches the folder, an `oms.json` manifest and environment notes. The repository's `.claude/skills/run-desktop` is only for development. [Built-in commands](slash-skills.md) ship as Studio code, not public packages, plugins, downloadable skills or personal files.

| Package | Studio ID | Entry | Additional requirements outside Studio |
| --- | --- | --- | --- |
| oms | film | Always active | Local filmmaking uses `@motionhub/oms` and FFmpeg |
| oms-video-breakdown | video-breakdown | `/video-breakdown` | Local FFmpeg, ffprobe and an agent that reads images |
| oms-video-recreate | video-recreate | `/video-recreate` | The above plus the base oms skill and CLI |
| oms-motion-extract | motion-extract | `/motion-extract` | As for breakdown, plus the MotionHub validator via npx |

- `apps/desktop/scripts/skills.mjs` inserts the shared film-format.md into references/studio.md. Film is the only public package bundled with Studio. The site build combines each optional command's Studio adapter and the Workflow section of its SKILL.md to make a downloadable guide. Site generation rejects collisions with built-in names.
- External agents install complete directories from GitHub. The specialized packages use references/cli.md, FFmpeg and local files instead of Studio IPC. The person confirms the shot plan in conversation. Breakdown and extraction stand alone; recreation also selects oms. The external host governs activation, permissions, model service and data transfer. Studio's task restrictions do not travel with the external package.
- npm prepack copies the same sources into dist/skills. `oms install codex` and `oms install claude` default to oms and accept a single package such as `--skill oms-video-breakdown`. Existing installations are not overwritten. A repository change is not itself an npm release.

## openmotion.studio/skills

The site lives in the separate openmotionstudio-web repository. Keep the original /skill guide and /playbooks, the /skills links from Home, Playbooks and the original guide, and the OMS CLI guide link from the catalog.

1. In a clean checkout run `python3 scripts/skill-site/build.py` (Python 3.10+ and a current Node.js 22 with native TypeScript loading for the command registry). Open dist/site/skills/index.html for a bilingual preview. Pages provide offline instructions and complete ZIP downloads. The script checks scripts/skill-site/catalogue.json examples against the source directories.
2. `/skills/index.json` exposes a schema and a skills array. Entries include id, name, title, summary, command, version, needs, optional companion, example, output, source, url, bytes and sha256. Only commands have cards. The website keeps the base ZIP in Quick start and redirects `/skills/oms/` there. Command routes are `/skills/video-breakdown/`, `/skills/video-recreate/` and `/skills/motion-extract/`.
3. Details include example output, Studio command, requirements, original instructions, GitHub source and download digest. Copy supplies a prompt to install and use a skill; the browser executes nothing. A ZIP contains the entire package directory. Extract at the project root, then use e.g. `npx skills add ./oms-video-breakdown`. Recreation also needs oms. Compare digests with a trusted manifest.
4. After merging to the default branch, check `npx skills add motionhubdev/openmotionstudio --list` and verify Codex and Claude Code separately in empty projects. From that commit, `python3 scripts/skill-site/build.py --published --out /tmp/oms-site` generates remote installation prompts. Sync /tmp/oms-site/skills into the site's site/skills, keeping older versioned ZIPs, and follow the site's release process. The default branch moves; use a digest-bearing ZIP to pin content.
5. Publish static files and ZIPs before updating the index. Check Worker content types for /skills, details, ZIP and JSON, navigation in both languages and old /skill links. Cache digest-named ZIPs long term, HTML and index briefly. Roll back pages and index together.

## Shared skill articles

The website repository owns the bilingual articles in `docs/skills/`, the captions in `scripts/skill-demos.json` and the media in `site/skills/demos/`. Run `node apps/desktop/scripts/sync-skill-stories.mjs ../openmotionstudio-web` from this repository after a website edit. Commit the resulting snapshot with Studio. Ordinary builds need no website checkout.

Studio renders the Markdown as React elements. It bundles the text and stills for offline reading and loads GIFs from openmotion.studio only in the detail view. Reduced motion uses stills by default. Sample downloads open in the browser. These articles are display content only. They never supply agent instructions, installation URLs or version decisions. A command without an article retains its catalog description.

## Studio's Skills page

**Settings → Skills** lives in Home, including when opened from an editor. **My skills** opens by default with installed official and personal cards. **Built-in commands** draws on the local registry and offers instructions and examples, not installation. **Discover** lists optional commands from the site. Search by English or Chinese name, command, description or keyword. Only My skills and Discover offer installation and official updates. Film itself is never listed for installation.

| Source | Location and lifecycle | Activation |
| --- | --- | --- |
| Film | Compiled with Studio, no downloaded override | Base instructions |
| Built-in actions | Registry and guides in Studio, updated with the app | One explicit command or a clear standalone request via `read_command` |
| Official command | User-installed `~/.oms/commands/<id>.json`, verified locally | Explicit `/` selection for a task |
| Personal skill | `~/.oms/skills/`, including imported files and saved drafts | Explicit conversation chip until removed ([personal skills](skills.md)) |

The page shows local content first. Reconnecting refreshes the index. Online previews, installs and updates do not retry file downloads automatically. `previewOfficialSkill(id, digest?)` reads the installed version without a digest or verifies an indexed version's size and SHA-256. It displays plain text without installing or activating it. When an update is available, compare both versions before choosing. Only the person starts an install, update or uninstall. Settings events refresh other windows.

An old preinstalled plugin is ignored, not deleted. Verified downloads and personal skills survive upgrades. A reserved built-in ID in the online catalog is skipped without hiding unrelated entries; older verified copies remain selectable by source. See [selection and collisions](slash-skills.md). Removing a download removes that picker entry without restoring a bundled version or modifying personal copies. A selected official guide can be customized in conversation: request an independently named personal draft and review it before saving. No update or removal rewrites messages already sent.

## Catalog and download protocol

1. `skill-catalog.ts` uses studioFetch to request `https://openmotion.studio/skills/index.json`. As for Playbooks, WebCatalog coalesces requests, caches successes for one hour and retries failures after 30 seconds. Limit 512 KiB and eight seconds; no credentials, redirects, project or reference data. Failure keeps the in-memory catalog but disables downloads. Installed commands still work offline.
2. Schema 1 command entries add `studio: {manifest, url, bytes, sha256}`. `scripts/skill-site/studio.mjs` uses the desktop compiler to produce `/skills/<id>/guide-<version>-<first 12 digest characters>.md`. The Worker caches the index for five minutes and versioned ZIPs and Markdown for a year. External ZIP and Studio text have separate digests.
3. The renderer reads `officialSkills(refresh)` and calls `changeOfficialSkill(id, digest)` with a digest to install or update, null to remove. The main process accepts downloads only from the current index, validates the manifest, ID, three-part numeric version and activation, and rejects downgrades, stale selections and concurrent writes to the same ID. A 32 KiB limit, byte count, SHA-256 and UTF-8 checks precede an atomic replacement from the same directory. Startup rechecks copies and skips damaged ones.
4. Only Markdown instructions reach the agent; the catalog does not install scripts or tools. HTTPS and repository review establish trust; digests verify integrity, not publisher identity. There is no independent publisher signature, revocation list or minimum-version negotiation. Keep tool protocols compatible and advance the version on changes. To roll back installed content, publish a higher revision.

## Integration and verification

With sibling repositories, run `python3 scripts/skill-site/build.py --out ../openmotionstudio-web/site` from Studio, then `node --test tests/worker.test.mjs` from the site. To serve local files use `python3 -m http.server 8899 --bind 127.0.0.1 --directory site`. Set `OMS_SKILLS_INDEX=http://127.0.0.1:8899/skills/index.json` and an isolated `OMS_COMMANDS_DIR` in the Studio test process. Offer a newer version or a new command, install it, restart offline and check local use, removal and independent personal copies.

- `npx skills add . --list` should find only the public packages above. Check Markdown, references and examples in an isolated installation.
- Use a temporary desktop plugin directory to verify that Film is the only bundled public skill. Verify optional guides against the shared workflows separately. Built-in actions must work without the catalog.
- Run npm pack in apps/cli and test the unpacked default install, named selection and unknown-name refusal. Builds must not rewrite skills sources.
- `python3 scripts/skill-site/test_site.py` checks pages, links, ZIPs, prompts and index consistency. Production downloads and live model runs are separate release checks.
