# Plugin icons

Each plugin's `icon.svg`, and each maker's mark in the catalogue of model services
(`apps/desktop/src/main/models/marks/`, ADR 0031), names the service it reaches and nothing more; the marks remain their
owners' trademarks.
They are drawn white on the colour in the plugin's `oms.json` (`icon.background`), through `<img>`, and a plugin's
icon is refused if it holds anything but a picture (`apps/desktop/src/main/plugins/registry.ts`).

| Icon | Where | Source | Licence | Colour |
| --- | --- | --- | --- | --- |
| Anthropic | `marks/anthropic.svg` | Simple Icons 16.39.0 | CC0 1.0 | Simple Icons' `191919` |
| DeepSeek | `marks/deepseek.svg`, `agent/dsh` | Simple Icons 16.39.0 | CC0 1.0 | Simple Icons' `5786FE` for the model service, `4D6BFE` for the agent |
| Google Gemini | `marks/gemini.svg`, `agent/gemini` | Simple Icons 16.39.0 | CC0 1.0 | Simple Icons' `8E75B2` |
| Grok | `agent/grok` | [Grok website favicon](https://grok.com/images/favicon.svg), original foreground paths cropped to the mark | Brand mark, no licence stated in SVG | `#101010` |
| MiniMax | `marks/minimax.svg`, `voice/minimax`, `mcp/minimax` | Simple Icons 16.39.0 | its owner's terms, simple-icons/simple-icons#13982 | Simple Icons' `E73562` |
| Ollama | `marks/ollama.svg` | Simple Icons 16.39.0 | CC0 1.0 | Simple Icons' `000000` |
| OpenRouter | `marks/openrouter.svg` | Simple Icons 16.39.0 | CC0 1.0 | Simple Icons' `94A3B8` |
| LM Studio | `marks/lmstudio.svg` | Simple Icons 16.39.0 | CC0 1.0 | Simple Icons' `000000` |
| ElevenLabs | `voice/elevenlabs` | Simple Icons 16.39.0 | CC0 1.0 | Simple Icons' `000000` |
| Kimi | `marks/kimi.svg`, `agent/kimi` | Simple Icons 16.39.0 | CC0 1.0 | Simple Icons' `000000` |
| Qwen | `marks/qwen.svg` | Simple Icons 16.39.0 | CC0 1.0 | Simple Icons' `6950EF` |
| OpenAI | `marks/openai.svg`, `voice/openai` | LobeHub Icons, `@lobehub/icons-static-svg` 1.107.0 | MIT | LobeHub's `#000` |
| Azure | `voice/azure` | LobeHub Icons, `@lobehub/icons-static-svg` 1.107.0 | MIT | Microsoft's Azure blue, `0078D4` |
| Zhipu (GLM) | `marks/glm.svg` | LobeHub Icons, `@lobehub/icons-static-svg` 1.107.0 | MIT | LobeHub's `#3859FF` |
| Claude Code | `agent/claude` | Simple Icons 16.39.0 | CC0 1.0 | Simple Icons' `D97757` |
| Codex | `agent/codex` | LobeHub Icons, `@lobehub/icons-static-svg` 1.107.0 | MIT | `#000000` |
| Volcano Engine | `marks/volcengine.svg` | models.dev's logo (`models.dev/logos/volcengine.svg`) | MIT, as models.dev | `1664FF` |
| SiliconFlow | `marks/siliconflow.svg` | models.dev's logo (`models.dev/logos/siliconflow-cn.svg`) | MIT, as models.dev | `7C3AED` |
| Antigravity | `agent/antigravity` | LobeHub Icons, `@lobehub/icons-static-svg` 1.107.0 | MIT | Google's blue, `3186FF` |
| fal | `mcp/fal` | LobeHub Icons, `@lobehub/icons-static-svg` 1.107.0 | MIT | LobeHub's colour mark, `EC0648` |
| Exa | `mcp/exa` | LobeHub Icons, `@lobehub/icons-static-svg` 1.107.0 | MIT | LobeHub's colour mark, `1F40ED` |
| Tavily | `mcp/tavily` | LobeHub Icons, `@lobehub/icons-static-svg` 1.107.0 | MIT | LobeHub's colour mark's red, `FE363B` |
| Firecrawl | `mcp/firecrawl` | LobeHub Icons, `@lobehub/icons-static-svg` 1.107.0 | MIT | LobeHub's colour mark, `FF4D00` |
| Perplexity | `mcp/perplexity` | Simple Icons 16.39.0 | CC0 1.0 | Simple Icons' `1FB8CD` |
| GitHub | `mcp/github` | Simple Icons 16.39.0 | CC0 1.0 | Simple Icons' `181717` |
| Brave Search | `mcp/brave` | Simple Icons 16.39.0 | CC0 1.0 | Simple Icons' `FB542B` |
| Replicate | `mcp/replicate` | Simple Icons 16.39.0 | CC0 1.0 | Simple Icons' `000000` |
| Runway | `mcp/runway` | LobeHub Icons, `@lobehub/icons-static-svg` 1.107.0 | MIT | `#000000` |
| LottieFiles | `mcp/lottiefiles` | Simple Icons 16.39.0 | CC0 1.0 | Simple Icons' `00DDB3` |
| Notion | `mcp/notion` | Simple Icons 16.39.0 | CC0 1.0 | Simple Icons' `000000` |
| Blender | `mcp/blender` | Simple Icons 16.39.0 | Blender's logo terms (blender.org/about/logo) | Simple Icons' `E87D0D` |
| Meshy | `mcp/meshy` | LobeHub Icons, `@lobehub/icons-static-svg` 1.107.0 | MIT | `#000000` |
| Tripo | `mcp/tripo` | LobeHub Icons, `@lobehub/icons-static-svg` 1.107.0 | MIT | `#000000` |

Simple Icons is simpleicons.org (simple-icons/simple-icons on GitHub); LobeHub Icons is lobehub/lobe-icons on GitHub.
OpenAI, Azure, Zhipu, Codex, Antigravity, fal, Exa, Tavily, Firecrawl and Runway are not in Simple Icons. A plugin with no icon (the film skill, Canva, which neither set carries) shows its name's initials.
