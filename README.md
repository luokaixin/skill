# 自定义 Skill 与远程 MCP Gateway

本仓库管理本人编写的自定义 Skill，并提供只读远程 MCP Skill Gateway。Agent 不预装整套 Skill，而是在任务匹配时获取最新正文和所需关联文件。

## Skill 列表

| Skill | 用途 | 运行依赖 |
|---|---|---|
| `article-clipper` | 提取并清理文章正文，保存到 Notion 文章剪藏 | 当前 Agent 必须安装并授权可用的 Notion 插件/MCP |
| `create-drawnix` | 生成可导入、可继续编辑的 drawnix 白板 JSON | 按任务读取 references；使用生成或视觉验收脚本时需要 Python 及其文档声明的依赖 |
| `dify-requirement-assistant` | 梳理 Dify 需求、设计工作流并生成或分析 DSL YAML | 需要导入或操作工作流时使用 Dify 平台 |

## 工作方式

```text
维护者提交并推送 main
        ↓
GitHub luokaixin/skill
        ↓
只读 MCP Skill Gateway
        ↓
list_skills → get_skill → get_skill_file
        ↓
需要该 Skill 的 Agent
```

- `list_skills` 只返回名称、描述、文件数量和最新 commit。
- `get_skill` 返回完整 `SKILL.md`、文件清单和实际 `sourceCommit`。
- `get_skill_file` 必须使用同一个 `sourceCommit` 获取关联文件。
- 文本按 JSON 文本返回，二进制使用 MCP Embedded Resource 返回。
- 每次默认获取都会重新解析 `main`；内容缓存以不可变 commit 为键。
- 服务不可用时明确报错，不把无法确认版本的内容当作最新版本。

## 仓库结构

```text
skill/
├── AGENTS.md
├── README.md
├── bootstrap/skill-router.md
├── mcp-server/
│   ├── src/
│   ├── test/
│   ├── package.json
│   └── package-lock.json
├── article-clipper/
├── create-drawnix/
└── dify-requirement-assistant/
```

`mcp-server` 和 `bootstrap` 不属于 Skill，不会被 MCP 列出。

## 本地开发

要求 Node.js 22.20 或更高版本。

```bash
# 安装依赖
npm --prefix mcp-server install

# 类型检查、构建和测试
npm --prefix mcp-server run typecheck
npm --prefix mcp-server run build
npm --prefix mcp-server test
```

启动开发服务前，设置服务端环境变量：

```bash
# 必填：MCP 调用方凭据，多个凭据用英文逗号分隔
export MCP_ACCESS_TOKENS="替换为足够长的随机凭据"

# 私有仓库必须配置；公开仓库也建议配置只读 Token 以提高配额
export GITHUB_TOKEN="替换为仅拥有本仓库 Contents Read 权限的 Token"

# 可选，默认值如下
export HOST="127.0.0.1"
export PORT="3000"
export MAX_FILE_BYTES="1048576"

npm --prefix mcp-server run dev
```

端点：

| 地址 | 鉴权 | 用途 |
|---|---|---|
| `http://127.0.0.1:3000/mcp` | `Authorization: Bearer <MCP_ACCESS_TOKENS 中的一项>` | Streamable HTTP MCP |
| `http://127.0.0.1:3000/healthz` | 无 | 存活检查 |

生产部署必须使用 HTTPS，并妥善配置环境变量、日志、速率限制和反向代理。`GITHUB_TOKEN` 只能保存在服务端，不能写入 Agent 配置或仓库。

## Agent 配置

每个 Agent 部署完成后需要：

1. 注册远程 MCP 地址，并配置独立 Bearer 凭据。
2. 将 `bootstrap/skill-router.md` 加入全局指令或规则。
3. 验证工具可见性、实际调用、插件依赖和关联文件获取。

不同 Agent 的具体配置入口以各自官方文档为准。不要把 GitHub Token 当作 MCP 访问凭据。

## Git 发布规则

任何新增、修改、更新、删除或重命名 Skill 的操作，都必须形成明确提交并成功推送到远端 `main`。本机未推送的修改不属于已发布内容。

```bash
git -C ~/skill pull --ff-only
git -C ~/skill status
git -C ~/skill diff
git -C ~/skill add <本次变更的文件或目录>
git -C ~/skill diff --cached
git -C ~/skill commit -m "<说明本次变更>"
git -C ~/skill push origin main
```

- 提交前检查并更新 `AGENTS.md`。
- Skill 列表、依赖或使用方式变化时更新本文件。
- Skill 内容推送后无需重新部署 MCP。
- MCP 服务代码变化后需要测试并重新部署。
- 未经本人明确要求，自动化工具不代替执行提交或推送。

## 安全约束

- 服务固定读取 `luokaixin/skill`，调用方不能指定其他仓库。
- 拒绝绝对路径、`..`、反斜杠穿越、空路径段和符号链接。
- 关联文件必须存在于对应 Skill 的 Git 文件清单中。
- 文件默认最大 1 MiB，可通过 `MAX_FILE_BYTES` 调整。
- MCP 端点使用独立凭据、每分钟限流和请求体大小限制。
- 日志不得记录访问凭据或私有 Skill 正文。

## 参考

- [Model Context Protocol](https://modelcontextprotocol.io/)
- [Agent Skills](https://agentskills.io)
- [OpenAI Codex AGENTS.md 指南](https://developers.openai.com/codex/guides/agents-md)
