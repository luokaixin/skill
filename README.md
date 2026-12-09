# 自定义 Skill 与 MCP Gateway

本仓库管理本人编写的自定义 Skill，并提供只读 MCP Skill Gateway。Agent 通过 `npx` 在本地启动 stdio MCP，按需读取 GitHub 最新 Skill，不预装整套内容，也不需要部署服务器。

## Agent 使用

要求使用方电脑安装 Node.js 22.20 或更高版本。npm 包发布后，配置：

```json
{
  "mcpServers": {
    "skill-gateway": {
      "command": "npx",
      "args": ["-y", "@urnotbudong/skill-gateway@latest"]
    }
  }
}
```

然后将 `bootstrap/skill-router.md` 加入 Agent 的全局指令或规则。

公开 GitHub 仓库下不需要 `MCP_ACCESS_TOKENS` 或 `GITHUB_TOKEN`。如果仓库改为私有，每个使用方需要在自己的环境配置仅拥有该仓库 Contents Read 权限的 `GITHUB_TOKEN`。

## Skill 列表

| Skill | 用途 | 运行依赖 |
|---|---|---|
| `article-clipper` | 提取并清理文章正文，保存到 Notion 文章剪藏 | 当前 Agent 必须安装并授权可用的 Notion 插件/MCP |
| `create-drawnix` | 生成可导入、可继续编辑的 drawnix 白板 JSON | 按任务读取 references；使用生成或视觉验收脚本时需要 Python 及其文档声明的依赖 |
| `dify-requirement-assistant` | 梳理 Dify 需求、设计工作流并生成或分析 DSL YAML | 需要导入或操作工作流时使用 Dify 平台 |

## 工作方式

```text
npm Registry：只分发 MCP 程序
        │ npx
        ▼
Agent → 本地 stdio MCP → GitHub luokaixin/skill 最新 main
                           │
                           └─ list_skills / get_skill / get_skill_file
```

- `list_skills` 只返回名称、描述、文件数量和最新 commit。
- `get_skill` 返回完整 `SKILL.md`、文件清单和实际 `sourceCommit`。
- `get_skill_file` 必须使用同一个 `sourceCommit` 获取关联文件。
- 文本按 JSON 文本返回，二进制使用 MCP Embedded Resource 返回。
- 每次默认获取都会重新解析 `main`；内容缓存以不可变 commit 为键。
- 服务不可用时明确报错，不把无法确认版本的内容当作最新版本。

## 两类更新

| 更新 | 发布动作 |
|---|---|
| Skill 正文、references、assets、脚本、新增、删除或重命名 | 只提交并推送 GitHub `main`，无需重新发布 npm |
| MCP 程序、依赖、工具接口或启动方式 | 提升 npm 版本，测试并发布新包 |

npm 缓存的是 MCP 程序，不是需要手动同步的 Skill 内容副本。

## 仓库结构

```text
skill/
├── AGENTS.md
├── README.md
├── bootstrap/skill-router.md
├── mcp-server/
│   ├── src/
│   │   ├── stdio.ts       # npm/npx 默认入口
│   │   ├── index.ts       # 可选 HTTP 入口
│   │   └── ...
│   ├── test/
│   ├── package.json
│   └── package-lock.json
├── article-clipper/
├── create-drawnix/
└── dify-requirement-assistant/
```

`mcp-server` 和 `bootstrap` 不属于 Skill，不会被 MCP 列出。

## 本地开发

```bash
npm --prefix mcp-server install
npm --prefix mcp-server run typecheck
npm --prefix mcp-server run build
npm --prefix mcp-server test
```

本地 stdio 运行：

```bash
# 公开仓库不需要 Token；私有仓库在本机设置只读 GITHUB_TOKEN
npm --prefix mcp-server run stdio
```

stdio 模式下 stdout 只用于 MCP 协议，日志写 stderr，不要求 `MCP_ACCESS_TOKENS`。

## npm 发布

发布前确认 npm 账号拥有 `@urnotbudong` scope，并完成登录和必要的 2FA。真实 Token 不得写入仓库。

```bash
# 程序变化时手动提升 package.json 版本，并同步锁文件
npm --prefix mcp-server install --package-lock-only

# 完整测试与打包检查
npm --prefix mcp-server test
npm pack ./mcp-server --dry-run

# 只有明确要求发布时才执行
npm publish ./mcp-server --access public
```

npm 包只包含 `dist/src` 和包元数据，不包含 Skill 内容、Secret、node_modules 或测试构建。Skill 内容变化时不要执行上述发布流程。

## 可选 HTTP 模式

需要集中远程服务时，仍可运行 Streamable HTTP：

```bash
cd mcp-server
export MCP_ACCESS_TOKENS="替换为足够长的随机凭据"
export GITHUB_TOKEN="替换为只读 Token"
export HOST="127.0.0.1"
export PORT="3000"
npm run dev
```

端点：

| 地址 | 鉴权 | 用途 |
|---|---|---|
| `http://127.0.0.1:3000/mcp` | Bearer MCP 凭据 | Streamable HTTP MCP |
| `http://127.0.0.1:3000/healthz` | 无 | 存活检查 |

生产 HTTP 部署必须使用 HTTPS，并保持单实例，除非另行实现共享会话或会话粘滞。

## Git 发布规则

任何 Skill 变更都必须形成明确提交并成功推送远端 `main`：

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
- 未经本人明确要求，自动化工具不代替执行 Git 提交、推送或 npm publish。

## 安全约束

- 固定读取 `luokaixin/skill`，调用方不能指定其他仓库。
- 拒绝绝对路径、路径穿越、符号链接和清单外文件。
- 文件默认最大 1 MiB，可通过 `MAX_FILE_BYTES` 调整。
- stdio 模式日志只写 stderr；HTTP 模式使用独立凭据和限流。
- npm 包、日志和 Agent 配置不得包含私有 GitHub Token。

## 参考

- [DesignOS 参考方案](https://designos.chantezy.space/)
- [Model Context Protocol](https://modelcontextprotocol.io/)
- [Agent Skills](https://agentskills.io)
- [OpenAI Codex AGENTS.md 指南](https://developers.openai.com/codex/guides/agents-md)
