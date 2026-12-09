export interface AppConfig {
  host: string;
  port: number;
  githubToken?: string;
  accessTokens: string[];
  maxFileBytes: number;
}

function parseInteger(value: string | undefined, fallback: number, name: string): number {
  const parsed = value === undefined ? fallback : Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(`${name} 必须是正整数`);
  }
  return parsed;
}

/** 从服务端环境读取配置；访问凭据不会写入日志或返回给 MCP 客户端。 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const accessTokens = (env.MCP_ACCESS_TOKENS ?? "")
    .split(",")
    .map((token) => token.trim())
    .filter(Boolean);

  if (accessTokens.length === 0) {
    throw new Error("必须配置 MCP_ACCESS_TOKENS，多个凭据使用英文逗号分隔");
  }

  const port = parseInteger(env.PORT, 3000, "PORT");
  if (port > 65535) {
    throw new Error("PORT 不能大于 65535");
  }

  return {
    host: env.HOST?.trim() || "127.0.0.1",
    port,
    githubToken: env.GITHUB_TOKEN?.trim() || undefined,
    accessTokens,
    maxFileBytes: parseInteger(env.MAX_FILE_BYTES, 1024 * 1024, "MAX_FILE_BYTES"),
  };
}
