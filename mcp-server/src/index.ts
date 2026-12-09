import { loadConfig } from "./config.js";
import { GitHubSkillSource } from "./github.js";
import { startHttpServer } from "./http.js";

async function main(): Promise<void> {
  const config = loadConfig();
  const source = new GitHubSkillSource({
    githubToken: config.githubToken,
    maxFileBytes: config.maxFileBytes,
  });
  const server = await startHttpServer(source, config);
  console.log(`Skill Gateway 已监听 http://${config.host}:${config.port}/mcp`);

  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

main().catch((error: unknown) => {
  console.error("Skill Gateway 启动失败", error);
  process.exitCode = 1;
});
