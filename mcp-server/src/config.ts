export interface SourceConfig {
  githubToken?: string;
  maxFileBytes: number;
}

export interface AppConfig extends SourceConfig {
  host: string;
  port: number;
  accessTokens: string[];
}

function parseInteger(value: string | undefined, fallback: number, name: string): number {
  const parsed = value === undefined ? fallback : Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(`${name} 必须是正整数`);
  }
  return parsed;
}

/** stdio 与 HTTP 共用的 GitHub 数据源配置，不要求 MCP_ACCESS_TOKENS。 */
export function loadSourceConfig(env: NodeJS.ProcessEnv = process.env): SourceConfig {
  return {
    githubToken: env.GITHUB_TOKEN?.trim() || undefined,
    maxFileBytes: parseInteger(env.MAX_FILE_BYTES, 1024 * 1024, "MAX_FILE_BYTES"),
  };
}

/** HTTP 模式额外要求访问凭据；stdio 模式不调用此函数。 */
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
    ...loadSourceConfig(env),
    host: env.HOST?.trim() || "127.0.0.1",
    port,
    accessTokens,
  };
}
