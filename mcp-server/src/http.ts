import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import express, { type Express, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import { requireBearerToken } from "./auth.js";
import type { AppConfig } from "./config.js";
import { createMcpServer } from "./mcp.js";
import type { SkillSource } from "./types.js";

const transports = new Map<string, StreamableHTTPServerTransport>();

function sessionId(request: Request): string | undefined {
  const value = request.headers["mcp-session-id"];
  return typeof value === "string" ? value : undefined;
}

function invalidSession(response: Response): void {
  response.status(400).json({
    jsonrpc: "2.0",
    error: { code: -32000, message: "MCP 会话无效或已过期" },
    id: null,
  });
}

/** 创建 HTTP 应用；/mcp 需要凭据，/healthz 只用于存活检查。 */
export function createHttpApp(source: SkillSource, config: AppConfig): Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "64kb" }));

  app.get("/healthz", (_request, response) => {
    response.json({ status: "ok" });
  });

  app.use(
    "/mcp",
    rateLimit({
      windowMs: 60_000,
      limit: 120,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      message: { error: { code: "RATE_LIMITED", message: "请求过于频繁" } },
    }),
    requireBearerToken(config.accessTokens),
  );

  app.post("/mcp", async (request, response) => {
    const existingSessionId = sessionId(request);
    const existingTransport = existingSessionId ? transports.get(existingSessionId) : undefined;

    try {
      if (existingTransport) {
        await existingTransport.handleRequest(request, response, request.body);
        return;
      }
      if (existingSessionId || !isInitializeRequest(request.body)) {
        invalidSession(response);
        return;
      }

      let transport: StreamableHTTPServerTransport;
      transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: () => randomUUID(),
        onsessioninitialized: (newSessionId) => {
          transports.set(newSessionId, transport);
        },
      });
      transport.onclose = () => {
        if (transport.sessionId) {
          transports.delete(transport.sessionId);
        }
      };

      const server = createMcpServer(source);
      await server.connect(transport);
      await transport.handleRequest(request, response, request.body);
    } catch (error) {
      console.error("处理 MCP POST 请求失败", error);
      if (!response.headersSent) {
        response.status(500).json({
          jsonrpc: "2.0",
          error: { code: -32603, message: "MCP 服务内部错误" },
          id: null,
        });
      }
    }
  });

  const handleSessionRequest = async (request: Request, response: Response) => {
    const id = sessionId(request);
    const transport = id ? transports.get(id) : undefined;
    if (!transport) {
      invalidSession(response);
      return;
    }
    try {
      await transport.handleRequest(request, response);
    } catch (error) {
      console.error("处理 MCP 会话请求失败", error);
      if (!response.headersSent) {
        response.status(500).json({ error: { code: "INTERNAL_ERROR", message: "MCP 服务内部错误" } });
      }
    }
  };

  app.get("/mcp", handleSessionRequest);
  app.delete("/mcp", handleSessionRequest);
  return app;
}

export async function startHttpServer(source: SkillSource, config: AppConfig): Promise<Server> {
  const server = createHttpApp(source, config).listen(config.port, config.host);
  await new Promise<void>((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  return server;
}
