# Plugin icons

Each plugin's `icon.svg` names the service it reaches and nothing more; the marks remain their owners' trademarks.
They are drawn white on the colour in the plugin's `oms.json` (`icon.background`), through `<img>`, and a plugin's
icon is refused if it holds anything but a picture (`apps/desktop/src/main/plugins/registry.ts`).

| Icon | Plugins | Source | Licence | Colour |
| --- | --- | --- | --- | --- |
| Anthropic | `model/anthropic` | Simple Icons 16.39.0 | CC0 1.0 | Simple Icons' `191919` |
| DeepSeek | `model/deepseek` | Simple Icons 16.39.0 | CC0 1.0 | Simple Icons' `5786FE` |
| Google Gemini | `model/gemini`, `agent/gemini` | Simple Icons 16.39.0 | CC0 1.0 | Simple Icons' `8E75B2` |
| MiniMax | `model/minimax`, `voice/minimax` | Simple Icons 16.39.0 | its owner's terms, simple-icons/simple-icons#13982 | Simple Icons' `E73562` |
| Ollama | `model/ollama` | Simple Icons 16.39.0 | CC0 1.0 | Simple Icons' `000000` |
| OpenRouter | `model/openrouter` | Simple Icons 16.39.0 | CC0 1.0 | Simple Icons' `94A3B8` |
| LM Studio | `model/lmstudio` | Simple Icons 16.39.0 | CC0 1.0 | Simple Icons' `000000` |
| ElevenLabs | `voice/elevenlabs` | Simple Icons 16.39.0 | CC0 1.0 | Simple Icons' `000000` |
| Kimi | `model/kimi`, `agent/kimi` | Simple Icons 16.39.0 | CC0 1.0 | Simple Icons' `000000` |
| Qwen | `model/qwen` | Simple Icons 16.39.0 | CC0 1.0 | Simple Icons' `6950EF` |
| OpenAI | `model/openai`, `voice/openai` | LobeHub Icons, `@lobehub/icons-static-svg` 1.107.0 | MIT | LobeHub's `#000` |
| Azure | `voice/azure` | LobeHub Icons, `@lobehub/icons-static-svg` 1.107.0 | MIT | Microsoft's Azure blue, `0078D4` |
| Zhipu (GLM) | `model/glm` | LobeHub Icons, `@lobehub/icons-static-svg` 1.107.0 | MIT | LobeHub's `#3859FF` |
| Claude Code | `agent/claude` | Simple Icons 16.39.0 | CC0 1.0 | Simple Icons' `D97757` |
| Codex | `agent/codex` | LobeHub Icons, `@lobehub/icons-static-svg` 1.107.0 | MIT | `#000000` |
| Antigravity | `agent/antigravity` | LobeHub Icons, `@lobehub/icons-static-svg` 1.107.0 | MIT | Google's blue, `3186FF` |

Simple Icons is simpleicons.org (simple-icons/simple-icons on GitHub); LobeHub Icons is lobehub/lobe-icons on GitHub.
OpenAI, Azure, Zhipu, Codex and Antigravity are not in Simple Icons. A plugin with no icon (the Custom preset, the film skill) shows its
name's initials.
