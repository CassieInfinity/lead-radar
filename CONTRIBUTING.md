# 贡献指南

欢迎参与 LeadRadar！先说清一条底线：**本项目采用 CC BY-NC 4.0 许可证，仅供交流学习，禁止商用。** 你的贡献也将以同一许可证发布。

## 提问题（Issue）

- 先翻一下 [docs/常见问题.md](docs/常见问题.md)，很多启动类问题在那里有答案。
- 报 bug 请带上：操作系统、Node 版本（`node -v`）、启动窗口的完整报错、你点了什么功能。
- **不要在 issue/PR 里贴你的 Token、真实线索数据或任何人的隐私信息。**

## 提交改动（Pull Request）

1. Fork 仓库，从 `main` 切新分支：`git checkout -b feat/你的功能名`。
2. 改完自测：`node server.js` 能启动，七个页面能打开，你改的功能实际点一遍。
3. 提交信息写清「改了什么、为什么」：如 `feat: 规则引擎新增本地服务行业词`。
4. 开 PR，描述里写明验证方式。

## 代码规矩

- **零第三方依赖**：只用 Node.js 内置模块。这是本项目的立身之本，引入 npm 依赖的 PR 会被直接拒绝（真有必要先开 issue 讨论）。
- 风格随现有代码：`'use strict'`、CommonJS、中文注释说明「为什么」，不追求花哨语法，Node ≥16 能跑为准。
- 前端原生 HTML/CSS/JS，不引入构建步骤。
- **安全红线**：Token、真实数据不许进仓库。`config.json` 和 `data.json` 已被 `.gitignore` 排除，提交前用 `git status` 再确认一遍。示例数据只能用虚构内容并标注「示例」。

## 高价值贡献方向

- **新平台 provider**：按 `lib/providers/xiaohongshu.js` 注释里的契约（`id / platform / implemented / needsToken / actions / probe`）接入新数据源，在 `lib/providers/index.js` 登记即可。小红书是现成的坑位。
- **规则引擎调优**：`lib/rules.js` 一个文件管全部词表与权重。欢迎提交带实测依据的词表补充（请在 PR 里附上：哪个词、命中什么场景、误伤什么场景）。
- **直播间抓取**：Roadmap 里的下个版本重点，欢迎先开 issue 对齐设计再动手。
- 文档与截图：`docs/` 教程改进、README 截图（放 `docs/images/`）。

## 行为准则

友善、就事论事。不贴他人隐私，不讨论绕过平台风控、群发骚扰类用法——这类 PR/issue 会被直接关闭。
