# AGENTS.md

## 项目目的

本仓库管理本人编写的自定义 Skill，并提供只读 MCP Skill Gateway。默认通过 npm 分发 MCP 程序，各 Agent 使用 `npx` 本地启动 stdio MCP，按需读取 GitHub 最新 Skill。

本文件适用于仓库内所有目录。子目录如需更具体的规则，可以新增更靠近该目录的 `AGENTS.md`；执行时同时遵守各级适用规则。

## 管理范围

- 仅管理本人编写、适合跨项目复用的自定义 Skill，以及配套的 MCP 服务和路由指令。
- 其他 Skill 不在管理范围内，无需额外管理。
- 不把账号、密钥、本机路径、内网地址或工作敏感内容写入仓库。

## 目录约定

```text
skill/
├── AGENTS.md
├── README.md
├── bootstrap/skill-router.md
├── mcp-server/
├── <skill-name>/SKILL.md
└── <skill-name>/{references,assets,scripts}/
```

- Skill 平铺在仓库根目录，一个 Skill 一个目录。
- 目录名必须与 `SKILL.md` 的 `name` 一致，使用小写字母、数字和连字符，并在仓库内唯一。
- `description` 必须说明用途和典型触发语句。
- README 和 `SKILL.md` 必须写明插件、运行时、外部服务等依赖。
- 关联文件使用 Skill 目录内的相对路径，不引用仓库外路径或本机绝对路径。
- 脚本必须说明用途、输入输出和副作用。
- `mcp-server`、`bootstrap` 和其他基础设施目录不是 Skill，不得被 MCP 列为 Skill。

## MCP 服务约束

- 默认使用 stdio，通过公共 npm 包和 `npx` 在使用方本机运行；Streamable HTTP 仅作为可选模式。
- 服务只读，固定读取 `luokaixin/skill`，不得允许调用方指定任意仓库。
- 默认读取 `main`，每次使用时解析为具体 commit SHA。
- 提供 `list_skills`、`get_skill`、`get_skill_file` 三个工具，分离元数据、正文和关联文件。
- `get_skill_file` 必须使用 `get_skill` 返回的 `sourceCommit`，确保同一次任务内版本一致。
- 拒绝绝对路径、`..`、路径穿越、符号链接逃逸和不在 Skill 文件清单内的文件。
- stdio 的 stdout 只用于 MCP 协议，日志写 stderr，不要求 MCP Bearer 凭据。
- 公开仓库无需 GitHub Token；私有仓库由使用方在本机配置只读 Token。HTTP 模式的 GitHub Token 只能保存在服务端。
- HTTP 模式需要独立凭据、HTTPS、速率限制和文件大小限制。
- 不在 Agent 上建立持久 Skill 内容副本；脚本和关联文件仅进入本次任务的临时工作区。
- 服务不可用时明确报错，不把无法确认版本的缓存声称为最新内容。

## 开发约定

- 开发阶段使用自动化测试、stdio/HTTP 协议测试和真实 GitHub 只读集成验证，不自动修改 Agent 配置。
- 开发完成并发布后，由用户进行四个 Agent 的 MCP 配置、工具调用和全局路由指令验收。
- 服务端使用 TypeScript 和官方 MCP SDK，具体命令以 `mcp-server/package.json` 为准。
- 主要函数和关键分支使用中文注释，说明作用、输入输出和副作用。
- 安全、鉴权、路径处理和版本解析必须配套自动化测试。
- 不引入与当前需求无关的搜索平台、向量数据库或复杂推荐系统。
- 不执行破坏性 Git 操作，不删除迁移备份，不绕过测试或安全检查。

## 每次提交前必须执行

1. 开始修改前同步远端；已有未提交变更时先妥善处理，不直接覆盖或丢弃。
2. 每次提交前更新本文件，确保规则、目录、接口和流程仍然准确。
3. Skill 列表、依赖或使用方式变化时，同步更新 `README.md`。
4. 检查 `SKILL.md`、frontmatter、目录名、引用路径、脚本和依赖说明。
5. 检查秘密、本机路径、误改文件和工具生成文件。
6. 运行与本次变更相关的测试；MCP 变更至少覆盖 stdio、路径安全、commit 一致性和错误处理，HTTP 变化还需覆盖鉴权。
7. 检查工作区、未暂存差异和最终暂存内容：

```bash
git -C ~/skill status
git -C ~/skill diff
git -C ~/skill add <本次变更的文件或目录>
git -C ~/skill diff --cached
```

## 提交与发布规则

- 新增、修改、更新、删除或重命名 Skill 后，只有形成明确提交并成功推送远端 `main`，发布才算完成。
- 一个提交对应一个完整逻辑变更，不混入无关修改。
- 未经用户明确要求，不代替用户执行 `git commit`、`git push` 或 `npm publish`。
- 用户要求提交时，使用说明变更内容和目的的提交信息，并再次确认暂存范围。
- 推送失败后先解决问题，不把本机修改视为已经发布。
- Skill 内容推送后无需重新部署 HTTP，也无需重新发布 npm。
- MCP 程序或依赖变化需要完整测试；stdio 程序发布前提升 npm 版本，HTTP 程序变化需要重新部署。
- 同一 npm 版本号不得重复发布；npm 包不得包含 Skill 内容、Secret、node_modules 或测试构建。

```bash
git -C ~/skill commit -m "<说明本次变更>"
git -C ~/skill push origin main
```

## 完成标准

- 变更符合本文件规则和相关测试要求。
- 文档、代码和实际行为一致。
- 新任务可以通过 MCP 获取最新 commit，正文与关联文件版本一致。
- Skill 内容变化不要求使用者更新 npm 包或重启 Agent。
- 使用方无需维护本地 Skill 仓库或远程服务器。
- 所有需要发布的变更均已提交并推送；未推送修改不视为已完成发布。

## 参考

- OpenAI Codex AGENTS.md 指南：<https://developers.openai.com/codex/guides/agents-md>
- Model Context Protocol：<https://modelcontextprotocol.io/>
- Agent Skills：<https://agentskills.io>
- DesignOS：<https://designos.chantezy.space/>
