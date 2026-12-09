import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { toGatewayError } from "./errors.js";
import type { SkillFileResult, SkillSource } from "./types.js";

function jsonText(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

function toolError(error: unknown) {
  const gatewayError = toGatewayError(error);
  return {
    isError: true,
    content: [
      {
        type: "text" as const,
        text: jsonText({
          error: { code: gatewayError.code, message: gatewayError.message },
        }),
      },
    ],
  };
}

function fileContent(file: SkillFileResult) {
  const metadata = {
    name: file.name,
    path: file.path,
    mimeType: file.mimeType,
    size: file.size,
    sourceRepository: file.sourceRepository,
    sourceCommit: file.sourceCommit,
    sourceUrl: file.sourceUrl,
  };

  if (file.isText) {
    return [
      {
        type: "text" as const,
        text: jsonText({ ...metadata, content: file.content.toString("utf8") }),
      },
    ];
  }

  // 二进制使用 MCP Embedded Resource，避免把 Base64 当作普通提示词注入上下文。
  return [
    { type: "text" as const, text: jsonText(metadata) },
    {
      type: "resource" as const,
      resource: {
        uri: file.sourceUrl,
        mimeType: file.mimeType,
        blob: file.content.toString("base64"),
      },
    },
  ];
}

/** 每次初始化连接创建独立 MCP 服务实例，工具共享只读数据源。 */
export function createMcpServer(source: SkillSource): McpServer {
  const server = new McpServer(
    { name: "skill-gateway", version: "0.1.0" },
    {
      instructions:
        "按需获取 luokaixin/skill 中的自定义 skill。先列元数据，再取正文；关联文件必须使用正文返回的 sourceCommit。",
    },
  );

  server.registerTool(
    "list_skills",
    {
      title: "列出可用 Skill",
      description: "只返回名称、描述、文件数量和 main 最新 commit，不返回 skill 正文。",
      inputSchema: {},
    },
    async () => {
      try {
        return { content: [{ type: "text" as const, text: jsonText(await source.listSkills()) }] };
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerTool(
    "get_skill",
    {
      title: "获取 Skill 正文",
      description: "获取指定 skill 的完整 SKILL.md、文件清单和实际 commit。默认读取 main 最新版本。",
      inputSchema: {
        name: z.string().describe("skill 名称"),
        ref: z.string().optional().describe("可选 Git ref，默认 main"),
      },
    },
    async ({ name, ref }) => {
      try {
        return {
          content: [
            { type: "text" as const, text: jsonText(await source.getSkill(name, ref)) },
          ],
        };
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerTool(
    "get_skill_file",
    {
      title: "获取 Skill 关联文件",
      description: "按 get_skill 返回的完整 commit SHA 获取 references、assets、脚本或其他关联文件。",
      inputSchema: {
        name: z.string().describe("skill 名称"),
        path: z.string().describe("相对于 skill 目录的文件路径"),
        ref: z.string().describe("get_skill 返回的 sourceCommit"),
      },
    },
    async ({ name, path, ref }) => {
      try {
        return { content: fileContent(await source.getSkillFile(name, path, ref)) };
      } catch (error) {
        return toolError(error);
      }
    },
  );

  return server;
}
