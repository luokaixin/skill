import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { createHttpApp } from "../src/http.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { SkillSource } from "../src/types.js";

const unusedSource: SkillSource = {
  async listSkills() {
    throw new Error("健康检查和鉴权测试不应读取数据源");
  },
  async getSkill() {
    throw new Error("健康检查和鉴权测试不应读取数据源");
  },
  async getSkillFile() {
    throw new Error("健康检查和鉴权测试不应读取数据源");
  },
};

async function withHttpServer(
  run: (baseUrl: string) => Promise<void>,
  source: SkillSource = unusedSource,
): Promise<void> {
  const app = createHttpApp(source, {
    host: "127.0.0.1",
    port: 0,
    accessTokens: ["valid-test-token"],
    maxFileBytes: 1024,
  });
  const server = app.listen(0, "127.0.0.1");

  try {
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address === "object");
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

test("临时 HTTP 服务的 /healthz 无需鉴权", async () => {
  await withHttpServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/healthz`);

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: "ok" });
  });
});

test("临时 HTTP 服务的 /mcp 对缺失或错误 Bearer 凭据返回 401", async () => {
  await withHttpServer(async (baseUrl) => {
    for (const authorization of [undefined, "Bearer wrong-test-token"]) {
      const headers = new Headers({ "Content-Type": "application/json" });
      if (authorization) {
        headers.set("Authorization", authorization);
      }
      const response = await fetch(`${baseUrl}/mcp`, {
        method: "POST",
        headers,
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
      });

      assert.equal(response.status, 401);
      assert.equal(response.headers.get("WWW-Authenticate"), "Bearer");
      assert.deepEqual(await response.json(), {
        error: { code: "UNAUTHORIZED", message: "MCP 访问凭据无效" },
      });
    }
  });
});

test("授权客户端通过 Streamable HTTP 发现并调用工具", async () => {
  const source: SkillSource = {
    async listSkills() {
      return {
        sourceRepository: "luokaixin/skill",
        sourceRef: "main",
        sourceCommit: "a".repeat(40),
        skills: [],
      };
    },
    async getSkill() {
      throw new Error("本测试只调用列表工具");
    },
    async getSkillFile() {
      throw new Error("本测试只调用列表工具");
    },
  };

  await withHttpServer(async (baseUrl) => {
    const client = new Client({ name: "http-test-client", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
      requestInit: { headers: { Authorization: "Bearer valid-test-token" } },
    });

    try {
      await client.connect(transport);
      const tools = await client.listTools();
      assert.deepEqual(
        tools.tools.map((tool) => tool.name).sort(),
        ["get_skill", "get_skill_file", "list_skills"],
      );
      const result = await client.callTool({ name: "list_skills", arguments: {} });
      assert.ok("content" in result && Array.isArray(result.content));
      const firstPart = result.content[0];
      assert.ok(firstPart?.type === "text");
      assert.equal(JSON.parse(firstPart.text).sourceCommit, "a".repeat(40));
    } finally {
      await client.close();
    }
  }, source);
});
