# OMS Skills 分发与官网目录

> **Status:** Current · **Updated:** 2026-12-20

说明技能如何分发到桌面端与官网。

## 源码与运行环境

根目录 [skills/](../../skills/README.md) 是唯一来源。`skills.sh.json` 指向它。每个目录包含标准 `SKILL.md`（name 与目录名一致）、桌面端 `oms.json` 和环境说明。仓库维护工具 `.claude/skills/run-desktop` 仍仅用于开发，不进入产品目录。

| 公开包 | Studio ID | 入口 | 额外依赖 |
|---|---|---|---|
| oms | film | 常驻 | 本地制片需 @motionhub/oms 和 FFmpeg |
| oms-video-breakdown | video-breakdown | /video-breakdown | 本地 FFmpeg、ffprobe、能读图的 Agent |
| oms-video-recreate | video-recreate | /video-recreate | 同上，另需 oms 基础 Skill 和 CLI |
| oms-motion-extract | motion-extract | /motion-extract | 同拆解，另用 npx 调用 MotionHub 校验器 |

- Studio 在构建时运行 `apps/desktop/scripts/skills.mjs`。Film 将共享的 film-format.md 插入 references/studio.md。三个专业包把 SKILL.md 的 Workflow 正文接到 Studio 适配说明之后。编译结果写入 resources/plugins/skill/<id>，沿用插件校验、安装和显式 [Slash 机制](slash-skills.md)。缺包、命名不符、工作流缺失时构建失败。
- 外部 Agent 从 GitHub 安装完整目录。专业包按 SKILL.md 读取 references/cli.md，以 FFmpeg 和本地文件替代 Studio IPC，分镜确认通过对话完成。视频拆解和 Motion 提取可独立使用。复刻的安装命令同时选择 oms。实际触发方式、文件权限、模型服务和数据传输由外部宿主控制。
- npm prepack 复制同一份源码到 dist/skills。新版 `oms install codex` 和 `oms install claude` 保留默认 oms，支持 `--skill oms-video-breakdown` 等单包选项。已存在的安装不会被覆盖。本更改未发布 npm 版本。

## openmotion.studio/skills

官网位于单独的 openmotionstudio-web 仓库。保留原 /skill 基础指南和 /playbooks。首页、Playbooks 页和原指南的导航与页脚链接到 /skills。官网目录保留 OMS CLI 指南的入口。

1. 在干净签出的公开仓库执行 `python3 scripts/skill-site/build.py`（Python 3.10+、Node.js 22.12+）。默认在 dist/site/skills 生成中英文预览，用浏览器打开 index.html。每页可以离线查看说明和下载完整 ZIP。示意内容来自 scripts/skill-site/catalogue.json，脚本校验其目录与源码一致。
2. /skills/index.json 提供 schema、skills 数组。每条包含 id、name、title、summary、command、version、needs、可选 companion、example、output、source、url、bytes、sha256。卡片和详情页由同一记录生成。详情路由为 /skills/oms/、/skills/video-breakdown/、/skills/video-recreate/、/skills/motion-extract/。
3. 详情展示交付示意、Studio 命令、运行依赖、原文、GitHub 源码及下载校验值。复制按钮一次提供安装与使用 Prompt。浏览器不执行用户机器上的命令。ZIP 顶层为完整技能目录，解压到项目根目录后运行 `npx skills add ./oms-video-breakdown`。复刻需另取 oms。校验值应和可信渠道的清单核对。
4. 合并到 GitHub 默认分支后先执行 `npx skills add motionhubdev/openmotionstudio --list`，并用空项目分别验证 Codex 和 Claude Code。通过后从对应提交执行 `python3 scripts/skill-site/build.py --published --out /tmp/oms-site`，生成远程安装 Prompt。将 /tmp/oms-site/skills 同步至官网 site/skills，保留旧的版本化 ZIP，按官网现有发布流程上线。GitHub 默认分支可前移，需固定内容时选择带摘要的 ZIP。
5. 先发布静态文件和 ZIP，最后更新目录索引。检查 Worker 对 /skills、详情页、.zip 和 JSON 返回正确类型，检查中英文导航与旧 /skill 链接。ZIP 使用内容摘要命名，可长期缓存。HTML 和索引应短缓存。回滚时切回上一组页面与索引。

## Studio 官方目录

首页和编辑器共用「设置 → Skill 技能」目录，入口位于「MCP 工具」下方。打开时先显示本地内容，再读取官网索引。索引复用 WebCatalog 的并发合并和瞬时故障重试，断网后恢复连接会重新检查。预览、安装和更新的文件下载不会自动重试。支持按中英文名称、命令、描述或关键词检索。

- 「发现」列出内置命令和在线官方命令。卡片打开详情，可复制示例提示词、查看输出示例、展开指令。影片制作始终包含在上下文中，不列为可选技能。
- 「我的技能」默认打开，官方和个人技能使用同一组横向卡片。左侧封面贴边，个人技能按来源显示图标。个人卡片提供编辑与卸载操作。两个标签页的搜索框右侧均提供「安装技能」。
- 官网版本更高时，两个页面都在技能卡片上显示更新操作。详情中可以分别展开两版指令。移除下载版前会提示回退版本或卸载影响。

主进程通过 `previewOfficialSkill(id, digest?)` 提供只读预览。不传摘要时读取本地生效版本。在线预览只允许当前索引中的请求，按安装流程校验字节数和 SHA-256，渲染为纯文本，不写入命令目录、不触发技能。断网仍可以查看本地指令。

首次安装、更新、恢复内置版和卸载均由用户发起。应用不会后台自动升级。一次设置变更通过原有 settings 事件通知各窗口，下一次打开 `/` 菜单即可选择。

| 类型 | 本地位置与版本规则 | 使用范围 |
|---|---|---|
| Film | 随应用构建，目录无下载覆盖入口 | 每次启动 Agent |
| 官方命令 | 内置版加可选的 `~/.oms/commands/<id>.json`，取版本较新者，同版优先下载副本 | 通过 `/` 明确选中，确认问题可以续用 |
| 个人 Skill | ADR 0065 的 `~/.oms/skills/`，包括自行编辑和 GitHub、ZIP、文件导入的内容 | 通过 `/` 添加到会话，移除标签后结束 |

官方命令和个人 Skill 在同一选择器中展示。官方项标注「本次任务」，同名个人项按原名称选取。个人库不会被目录更新覆盖。内置命令无需联网即可使用，目录不提供同版本重复安装。更新或删除下载版不影响已发给模型的消息，下一条消息（含确认回复）重新解析当前版本。只有下载版的命令卸载后从菜单消失。新命令可只加入根目录 skills 和站点元数据，加入 plugins/catalogue.json 的 required 列表后才随应用分发。

### 目录与下载协议

1. 主进程 `skill-catalog.ts` 通过 studioFetch 请求 `https://openmotion.studio/skills/index.json`。沿用 Playbooks 的一小时成功缓存、30 秒失败重试和相同请求合并。最多 512 KiB、8 秒，无凭证、拒绝跳转。请求不携带项目或参考视频。失败保留内存中的目录，禁用下载，本地命令仍可使用。
2. schema 1 的命令条目增加 `studio: {manifest, url, bytes, sha256}`。命令文本由 `scripts/skill-site/studio.mjs` 调用与桌面相同的编译器生成，路径严格为 `/skills/<id>/guide-<version>-<摘要前12位>.md`。Worker 对索引缓存五分钟，对版本化 ZIP 和 Markdown 缓存一年。外部 ZIP 和 Studio 文本分别计算摘要。
3. 渲染进程通过 `officialSkills(refresh)` 读取状态，调用 `changeOfficialSkill(id, digest)` 安装或更新，传 null 移除。主进程只接受当前清单中的命令，校验 manifest、ID、三段数字版本和激活方式，拒绝降级、过期选择、同 ID 并发写入。下载上限 32 KiB，按实际字节数、SHA-256 和 UTF-8 校验，临时文件与目标同目录，写完再原子替换。启动时重新校验，损坏副本跳过。
4. Studio 只把 Markdown 指令交给 Agent，禁止目录下载脚本或注入新工具。发布者依靠官网 HTTPS 和仓库审阅建立信任，摘要只检查内容完整性。当前没有独立发布者签名、撤销清单或最低客户端版本协商。发布者应保持工具协议兼容，变更内容时递增版本。回滚已安装内容应发布更高修订号，或手动恢复内置版。

### 联调

两个仓库平级时，在 Studio 仓库运行 `python3 scripts/skill-site/build.py --out ../openmotionstudio-web/site`，再从官网仓库运行 `node --test tests/worker.test.mjs`。本地可用 `python3 -m http.server 8899 --bind 127.0.0.1 --directory site` 提供静态文件。测试 Studio 进程设置 `OMS_SKILLS_INDEX=http://127.0.0.1:8899/skills/index.json` 和独立的 `OMS_COMMANDS_DIR`。用测试索引提供更高版本或新增命令，先安装，再断网重启，核对选择器、恢复内置版和个人库不受影响。

## 验收

- `npx skills add . --list` 应只发现四个公开包。用独立安装目录核对 Markdown、参考文件和示例都随包复制。
- 桌面测试用临时插件目录，通过同一生成器构建四个 Skill。检查常驻 Film、Slash 状态、适配说明与共享工作流。
- 在 apps/cli 执行 npm pack，解包后验证默认安装、按名称安装和拒绝未知名称。构建不改写 skills 源文件。
- 执行 `python3 scripts/skill-site/test_site.py` 验证页面、链接、ZIP 内容、安装提示与索引一致性。正式发布后另需线上下载和真机模型验证。
