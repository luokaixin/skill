import assert from "node:assert/strict";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { CallToolRequest, CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { GatewayError } from "../src/errors.js";
import { createMcpServer } from "../src/mcp.js";
import {
  DEFAULT_REF,
  SOURCE_REPOSITORY,
  type SkillFileResult,
  type SkillListResult,
  type SkillResult,
  type SkillSource,
} from "../src/types.js";

const COMMIT = "c".repeat(40);
const MARKDOWN = "---\nname: demo-skill\ndescription: SDK 测试 Skill\n---\n# Demo\n";

class FakeSkillSource implements SkillSource {
  readonly calls: Array<{ method: string; args: unknown[] }> = [];

  async listSkills(): Promise<SkillListResult> {
    this.calls.push({ method: "listSkills", args: [] });
    return {
      sourceRepository: SOURCE_REPOSITORY,
      sourceRef: DEFAULT_REF,
      sourceCommit: COMMIT,
      skills: [{ name: "demo-skill", description: "SDK 测试 Skill", fileCount: 3 }],
    };
  }

  async getSkill(name: string, ref: string = DEFAULT_REF): Promise<SkillResult> {
    this.calls.push({ method: "getSkill", args: [name, ref] });
    if (name !== "demo-skill") {
      throw new GatewayError(404, "SKILL_NOT_FOUND", "虚构 Skill 不存在");
    }
    return {
      name,
      description: "SDK 测试 Skill",
      markdown: MARKDOWN,
      files: [
        { path: "SKILL.md", size: Buffer.byteLength(MARKDOWN), mimeType: "text/markdown" },
        { path: "references/note.txt", size: 6, mimeType: "text/plain" },
        { path: "assets/pixel.png", size: 4, mimeType: "image/png" },
      ],
      sourceRepository: SOURCE_REPOSITORY,
      sourceRef: ref,
      sourceCommit: COMMIT,
      sourceUrl: `https://github.com/luokaixin/skill/tree/${COMMIT}/demo-skill`,
    };
  }

  async getSkillFile(name: string, path: string, ref: string): Promise<SkillFileResult> {
    this.calls.push({ method: "getSkillFile", args: [name, path, ref] });
    const isText = path === "references/note.txt";
    const content = isText ? Buffer.from("文本内容") : Buffer.from([0, 1, 2, 255]);
    return {
      name,
      path,
      mimeType: isText ? "text/plain" : "image/png",
      size: content.byteLength,
      isText,
      content,
      sourceRepository: SOURCE_REPOSITORY,
      sourceCommit: ref,
      sourceUrl: `https://github.com/luokaixin/skill/blob/${ref}/${name}/${path}`,
    };
  }
}

async function callTool(client: Client, params: CallToolRequest["params"]): Promise<CallToolResult> {
  const result = await client.callTool(params);
  assert.ok("content" in result && Array.isArray(result.content));
  return result as CallToolResult;
}

function textPart(result: CallToolResult, index = 0): string {
  const part = result.content[index];
  assert.ok(part && part.type === "text");
  return part.text;
}

/** 使用真实 SDK Client 和内存传输调用工具，不绕过 MCP 协议层。 */
async function withMcpClient(source: SkillSource, run: (client: Client) => Promise<void>): Promise<void> {
  const server = createMcpServer(source);
  const client = new Client({ name: "virtual-test-client", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

  try {
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    await run(client);
  } finally {
    await Promise.allSettled([client.close(), server.close()]);
  }
}

test("SDK 客户端发现三个工具并实际调用 list_skills", async () => {
  const source = new FakeSkillSource();
  await withMcpClient(source, async (client) => {
    const tools = await client.listTools();
    assert.deepEqual(tools.tools.map((tool) => tool.name).sort(), ["get_skill", "get_skill_file", "list_skills"]);

    const result = await callTool(client,{ name: "list_skills", arguments: {} });
    const payload = JSON.parse(textPart(result));
    assert.equal(payload.sourceRepository, "luokaixin/skill");
    assert.equal(payload.sourceCommit, COMMIT);
    assert.deepEqual(payload.skills, [{ name: "demo-skill", description: "SDK 测试 Skill", fileCount: 3 }]);
    assert.equal("markdown" in payload, false);
    assert.deepEqual(source.calls, [{ method: "listSkills", args: [] }]);
  });
});

test("SDK 客户端实际调用 get_skill，默认 ref 为 main 并返回正文清单", async () => {
  const source = new FakeSkillSource();
  await withMcpClient(source, async (client) => {
    const result = await callTool(client,{ name: "get_skill", arguments: { name: "demo-skill" } });
    const payload = JSON.parse(textPart(result));

    assert.equal(payload.name, "demo-skill");
    assert.equal(payload.markdown, MARKDOWN);
    assert.equal(payload.sourceRef, "main");
    assert.equal(payload.sourceCommit, COMMIT);
    assert.equal(payload.files.length, 3);
    assert.deepEqual(source.calls, [{ method: "getSkill", args: ["demo-skill", "main"] }]);
  });
});

test("get_skill_file 将文本文件作为 JSON 文本内容返回", async () => {
  const source = new FakeSkillSource();
  await withMcpClient(source, async (client) => {
    const result = await callTool(client,{
      name: "get_skill_file",
      arguments: { name: "demo-skill", path: "references/note.txt", ref: COMMIT },
    });

    assert.equal(result.content.length, 1);
    const payload = JSON.parse(textPart(result));
    assert.equal(payload.path, "references/note.txt");
    assert.equal(payload.content, "文本内容");
    assert.equal(payload.mimeType, "text/plain");
    assert.equal(payload.size, Buffer.byteLength("文本内容"));
    assert.equal(payload.sourceCommit, COMMIT);
    assert.deepEqual(source.calls, [
      { method: "getSkillFile", args: ["demo-skill", "references/note.txt", COMMIT] },
    ]);
  });
});

test("get_skill_file 将二进制文件作为 Base64 Embedded Resource 返回", async () => {
  const source = new FakeSkillSource();
  await withMcpClient(source, async (client) => {
    const result = await callTool(client,{
      name: "get_skill_file",
      arguments: { name: "demo-skill", path: "assets/pixel.png", ref: COMMIT },
    });

    assert.equal(result.content.length, 2);
    const metadata = JSON.parse(textPart(result));
    assert.equal(metadata.path, "assets/pixel.png");
    assert.equal(metadata.mimeType, "image/png");
    assert.equal("content" in metadata, false);

    const resourcePart = result.content[1];
    assert.ok(resourcePart && resourcePart.type === "resource");
    assert.equal(resourcePart.resource.mimeType, "image/png");
    assert.ok("blob" in resourcePart.resource);
    assert.deepEqual(Buffer.from(resourcePart.resource.blob, "base64"), Buffer.from([0, 1, 2, 255]));
  });
});

test("工具内部错误通过 isError 和结构化 JSON 返回，而不是中断 SDK 调用", async () => {
  const source = new FakeSkillSource();
  await withMcpClient(source, async (client) => {
    const result = await callTool(client,{ name: "get_skill", arguments: { name: "missing-skill" } });

    assert.equal(result.isError, true);
    assert.deepEqual(JSON.parse(textPart(result)), {
      error: { code: "SKILL_NOT_FOUND", message: "虚构 Skill 不存在" },
    });
  });
});
