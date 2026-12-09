#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadSourceConfig } from "./config.js";
import { GitHubSkillSource } from "./github.js";
import { createMcpServer } from "./mcp.js";

/** npm/npx 默认入口；stdio 日志只能写 stderr，stdout 保留给 MCP 协议。 */
async function main(): Promise<void> {
  const config = loadSourceConfig();
  const source = new GitHubSkillSource(config);
  const server = createMcpServer(source);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Skill Gateway stdio 已启动");
}

main().catch((error: unknown) => {
  console.error("Skill Gateway stdio 启动失败", error);
  process.exitCode = 1;
});
