# OMS 接入 Grok CLI 的技术方案与执行计划

2026-12-17 · 面向桌面端开发、测试和发布团队 · 当前阶段为 Windows 集成验证

## 1. 交付范围与发布判断

建议先开放 Windows 预览，完成第 6 节的 P0 验收后再发布。当前工作区已经实现插件、原生提问、Studio 提问和生成素材导入。测试基线为 Windows、Grok CLI 2.0.21 unified、Grok 4.7。尚未发布，也没有在 macOS 或 Linux 上验证。

用户安装 Grok CLI、执行 `grok login`，然后在 OMS 插件管理中安装 Grok CLI 并在项目里选择它。用户沿用 CLI 的账号、模型和额度。OMS 不保存 Grok 凭据。第一版不接入独立的 Imagine API，不承诺旧版 `cursor-agent`、Fast 模式开关或生成费用统计。

| 用户操作 | 已验证的结果 | 待补证据 |
| --- | --- | --- |
| 选择 Grok 开始对话 | 真实 Electron 窗口能发起多轮对话 | 无登录、旧版本、只安装别名时的完整界面 |
| 回答原生问题 | 单选、多题、多选、自由输入、重载后续答、取消和停止通过 | 物理关窗时的多窗口联调 |
| 回答 Studio 问题 | 真机确认一张卡及下一轮回复，测试覆盖两种事件顺序 | 第三方 CLI 升级后复测 |
| 生成图片、视频 | 同一项目完成真实生成、导入、预览两段画面和撤销 | macOS、Linux 实机验证 |

## 2. 进程和会话

```mermaid
flowchart TD
    UI[Assistant 面板] <-->|IPC| W[项目 Workspace]
    W --> A[AcpAdapter]
    A <-->|ACP v1 JSON-RPC / stdio| G[Grok CLI]
    G -->|原生问题 RPC| Q[Interviews]
    Q <-->|问题事件与答案| W
    G <-->|HTTP MCP| M[Studio MCP]
    M --> W
    G -->|生成| C[Grok 项目缓存]
    C -->|import_grok_media| P[项目 media 目录]
    P --> F[预览与项目历史]
```

- **发现。** [插件清单](../../plugins/agent/grok/oms.json) 只注册一个 `grok`。按顺序查找 `~/.grok/bin/grok` 和同目录的 `agent`，Windows 带 `.exe`。本机两者哈希相同。沿用 Harness 的固定路径探测，避免执行项目内同名程序。2.0.21 是已测版本下限。
- **启动。** 在项目目录运行 `grok agent --no-leader stdio`。只有别名时执行 `agent agent --no-leader stdio`。独立进程便于按项目管理生命周期。交互依赖双向 RPC，单次 `-p` 输出无法承载这套原生问答流程。
- **握手。** 初始化 ACP v1，在 `session/new` 注入本次 Studio MCP 地址与启用的转发服务。通过 `configOptions` 读取模型和 `thought_level`，不硬编码模型数量。CLI 未声明系统提示追加能力时，首条消息携带 Studio 指令。
- **连续性。** 同项目复用会话。重启或 MCP 服务变化时，按能力选择 `session/resume` 或 `session/load` 并传入新地址，恢复失败沿用 Harness 的新会话交接。可见历史由项目的 `.oms/agent.json` 保存。恢复历史不会恢复已经失效的 RPC。
- **中止。** 通过 AbortSignal 终止等待，发出 `session/cancel`。现有 ACP 适配器等待 10 秒仍未结束就关闭进程。Grok 不支持 OMS 的轮内追加，普通新消息按现有队列处理。

实现入口为 [ACP 适配器](../../apps/desktop/src/main/agent/acp.ts)、[Workspace](../../apps/desktop/src/main/workspace.ts) 和 [Harness 说明](agent-harness.md)。外部协议参考 [CLI reference](https://docs.grok.com/build/cli/reference) 与 [Headless & scripting](https://docs.grok.com/build/cli/headless-scripting)。下述扩展方法和缓存布局基于版本实测，升级时需要重新验证。

## 3. Ask 兼容设计

| 入口 | 何时展示 | 用户回答去向 | 何时关闭 |
| --- | --- | --- | --- |
| Grok 原生 `_x.ai/ask_user_question` | 当前会话发来 RPC 请求 | `answerInterview` IPC → 原请求的 JSON-RPC result | 提交、取消、停止或轮次结束 |
| Studio MCP `ask_person` | 工具步骤记录问题，结束当前轮后开放选项 | 选项或自由文本作为下一条用户消息 | 用户回答、停止或重置 |
| ACP `session/request_permission` | 工具需要授权时 | 既有审批通道 | 允许、拒绝或取消 |

### 原生问题

1. 校验插件、sessionId 和活动轮次。保留 JSON-RPC 请求 ID，包括数值 0。按 toolCallId 删除等待命名的工具步骤，避免生成第二张交互卡。
2. [Interviews](../../apps/desktop/src/main/agent/interviews.ts) 为每次请求创建窗口内 UUID，保存待完成的 Promise。问题文本作为答案键，拒绝空问题和同批重复题干。
3. [面板](../../apps/desktop/src/renderer/src/assistant.tsx) 在当前轮显示未完成的 interview，支持选项描述、单选、多选和补充文字。用户逐题作答后才可提交。多条请求按显示顺序处理。
4. 主进程复核回答数量、空值和单选约束。提交后删除等待项，拒绝迟到或重复回答。只用题干和标签回传，避免重复发送 ID 映射。多选以逗号和空格连接。
5. 取消返回 `{"outcome":"cancelled"}`。卡片取消与停止整轮是独立操作。问题答案不进入权限记忆。当前不暴露 `chat_about_this` 和 `skip_interview`。

实测多题响应示例

```json
{
  "jsonrpc": "2.0",
  "id": 0,
  "result": {
    "outcome": "accepted",
    "answers": {
      "Which fruits?": "Apple, Plum",
      "Which drink?": "Water"
    }
  }
}
```

### 防止重现 Antigravity 的漏卡问题

- Grok 可能先发 `search_tool`，再发 `use_tool`，最后才在更新中给出 `open_motion_studio__ask_person`。过滤 SearchTool 和搜索标题，工具搜索不算提问。
- ACP 解包 `rawInput.tool_input` 以识别实际工具。Grok 的 `studioQuestions` 只用已校验的 Studio MCP `asked` 事件创建卡片和结果，过滤重复的 ACP 提问步骤及其结果。其他 Agent 沿用原有逻辑。
- 命令和编辑不能因标题像 Studio 工具就自动放行。原生提问、下一轮消息及授权选择分开处理。
- 每轮接受一次 Studio 提问，重复调用返回错误。两种顺序都要得到同一张卡片。原生提问可以在一张卡内提交多题。

## 4. 原生媒体生成与导入

用户明确请求 AI 素材后，Grok 使用原生 GenerateImage 或 GenerateVideo，额度与可用性由账号决定。沿用 OMS 工具审批，不启用全局自动批准。拒绝、额度不足或生成失败时，报告原因，避免自动重复计费。

实测请求 `media/boat.png` 后 CLI 实际写入缓存中的 `boat.jpg`。因此 [Studio MCP](../../apps/desktop/src/main/agent/studio-mcp.ts) 仅向 Grok 提供 [import_grok_media](../../apps/desktop/src/main/agent/grok-media.ts)。由 Agent 在每次生成后主动调用，传入实际文件名。当前没有目录监听或自动扫描。

| 步骤 | 约束 |
| --- | --- |
| 定位 | 根据项目绝对路径推导 `~/.grok/agent-host/projects/<key>/assets/`。只接收文件名，禁止目录、盘符和隐藏文件 |
| 校验 | JPEG、PNG、WebP、MP4，单文件上限 100 MiB。检查普通文件、硬链接数和真实路径 |
| 探测 | Electron nativeImage 读取尺寸，ffmpeg 探测视频尺寸、时长、帧率和音轨 |
| 落盘 | 校验活动轮次和可写路径，独占复制到 `media/`，重名时增加数字后缀 |
| 使用 | 依据返回的相对路径引用素材，视频按实际时长编排。生成文件随项目历史记录，原始缓存保留 |

已测样本为 1024×1024 JPEG 和 848×480、24 fps、1.04 秒、带音轨的 MP4。视频按项目 clip 使用。此次未改变通用图片、音频和字体素材选择器的视频分类。

**来源确认。** 不同项目的路径可能映射到同一个缓存键。每次导入都展示完整源路径，只允许本次确认或拒绝，不记住会话许可。确认后复查文件标识、链接数、变更时间和长度，打开源文件后按块复制。停止或校验失败时清理未完成的副本。用户拒绝时提示 Agent 不要重试或另行复制。该机制无法限制 CLI 在 Studio 工具之外自行调用的本机功能。

## 5. 自动化和复现

在仓库根目录执行，使用已有依赖。真实测试启动隔离的 Electron 用户目录和临时项目，CLI 仍使用本机账户。测试脚本只为本次样本缓存内指定文件点击一次导入许可。启用付费生成后还可为指定生成工具各选择一次允许。

```powershell
Set-Location apps/desktop
pnpm typecheck
pnpm build
pnpm exec vitest run --testTimeout 30000 --maxWorkers 4
node scripts/test-grok.mjs
```

已有样本时，在同一目录单独验证导入。样本目录必须含 `boat.jpg` 和 `boat.mp4`。脚本会在测试项目对应缓存中放置副本，并与导入结果逐字节比较。

```powershell
$env:OMS_GROK_FIXTURE = 'C:\test-data\grok'
node scripts/test-grok.mjs --only-media
Remove-Item Env:OMS_GROK_FIXTURE
```

确认可使用生成额度后，清除上述变量并运行 `node scripts/test-grok.mjs --media`。变量存在时样本分支优先。单独使用 `--only-media` 必须同时提供样本目录或 `--media`，否则不会执行媒体用例。

**本轮记录。** Windows 相关测试 219 项通过。Windows 全量在补充最后两项测试前为 1125 通过、17 跳过、12 项创建符号链接被系统拒绝。WSL Ubuntu 24.04 用隔离副本和锁定依赖重跑最终全量，91 个文件共 1138 通过、18 跳过。WSL 单测不代表 Linux 桌面实测。隐藏窗口偶有截图失败，交互断言独立检查 DOM、尺寸、模型回复和文件内容。

## 6. 验收记录与后续计划

Windows 测试采用真实 Electron、Grok CLI 和账号。断连、未登录及部分异常用例采用独立子进程回放。

| 顺序 | 进展 | 验收证据与待办 |
| --- | --- | --- |
| P0-A | 已通过核心用例 | 实机完成同轮回答、下一轮回答、多题多选、重载后提交 Linen、单独取消和整轮停止。回放覆盖 ID 0、断连、乱序、迟到答案和窗口隔离。关闭窗口期间的实际并发操作仍待补测 |
| P0-B | 已加固 | 测试覆盖键碰撞、拒绝、硬链接、符号链接、确认后替换、复制中止和重名保护。拒绝生成的测试覆盖审批返回值，未验证服务端计费 |
| P0-C | 跨环境回归通过 | WSL 全量及 Windows 相关测试通过。别名路径和最低版本由清单测试覆盖，登录错误通过模拟 ACP 校验。仅安装别名时的界面仍待实测 |
| P0-D | 已通过 | 同一测试项目生成纸船 JPEG、MP4 并逐项批准导入，测试脚本创建临时影片引用两个文件，检查两组实际预览帧，再还原影片并撤销素材检查点。缓存仍存在，原影片逐字节一致 |
| P1 | 跨平台，1–2 人日 | 在 macOS、Linux 分别确认安装位置、权限、别名、缓存键、提问与媒体导入。验证升级后会话恢复 |
| P2 | 后续迭代，单独排期 | 评估 Fast 选择器、更多原生提问操作、生成进度与账号额度提示。无可靠数据时不估算费用 |

后续平台分别验收安装、原生提问、缓存路径和媒体导入。共享日志不要包含账号、题干、答案或完整本地路径。

## 7. 发布与回退

1. 保持插件可选。先向 Windows 测试用户开放，记录启动耗时、原生问题完成或取消、导入成功或失败以及停止后残留进程。优先使用本地脱敏诊断。
2. 若发生跨项目导入、拒绝后继续生成、重复收费、卡片阻塞或既有 Agent 审批回归，暂停扩大发布。先复现并留存最小协议样本。
3. 用户可停止当前任务、切换其他 Agent，再卸载 Grok 插件。发布端可回退到上一稳定构建。保留项目历史、已复制的素材与用户 CLI 配置。当前没有独立的远程开关。
4. 修复后重跑对应失败场景和全部 Ask 用例，再恢复发布。
