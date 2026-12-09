import assert from "node:assert/strict";
import { test } from "node:test";
import { isAuthorized } from "../src/auth.js";
import { loadConfig, loadSourceConfig } from "../src/config.js";

test("Bearer 鉴权接受任一已配置凭据并忽略 token 两端空白", () => {
  const tokens = ["first-test-token", "second-test-token"];

  assert.equal(isAuthorized("Bearer first-test-token", tokens), true);
  assert.equal(isAuthorized("Bearer   second-test-token  ", tokens), true);
});

test("Bearer 鉴权拒绝缺失、格式错误、空白和不匹配的凭据", () => {
  const tokens = ["expected-test-token"];
  const headers = [
    undefined,
    "",
    "expected-test-token",
    "Basic expected-test-token",
    "bearer expected-test-token",
    "Bearer ",
    "Bearer wrong-test-token",
    "Bearer expected-test-token-extra",
  ];

  for (const header of headers) {
    assert.equal(isAuthorized(header, tokens), false, `不应接受凭据头: ${String(header)}`);
  }
  assert.equal(isAuthorized("Bearer expected-test-token", []), false);
});

test("stdio 数据源配置不要求 MCP 访问 token", () => {
  assert.deepEqual(loadSourceConfig({}), {
    githubToken: undefined,
    maxFileBytes: 1024 * 1024,
  });
  assert.deepEqual(
    loadSourceConfig({ GITHUB_TOKEN: " readonly-token ", MAX_FILE_BYTES: "2048" }),
    { githubToken: "readonly-token", maxFileBytes: 2048 },
  );
});

test("配置必须至少包含一个非空 MCP 访问 token", () => {
  for (const value of [undefined, "", " ,  , "]) {
    assert.throws(
      () => loadConfig({ MCP_ACCESS_TOKENS: value }),
      /必须配置 MCP_ACCESS_TOKENS/,
    );
  }
});

test("配置拆分并清理访问 token，GitHub token 可以保持未配置", () => {
  const config = loadConfig({
    MCP_ACCESS_TOKENS: " first-test-token, ,second-test-token ",
  });

  assert.deepEqual(config, {
    host: "127.0.0.1",
    port: 3000,
    githubToken: undefined,
    accessTokens: ["first-test-token", "second-test-token"],
    maxFileBytes: 1024 * 1024,
  });
});

test("配置读取自定义监听和文件限制，并拒绝非法正整数", () => {
  const config = loadConfig({
    MCP_ACCESS_TOKENS: "test-token",
    HOST: " 0.0.0.0 ",
    PORT: "4321",
    GITHUB_TOKEN: " virtual-github-token ",
    MAX_FILE_BYTES: "2048",
  });

  assert.equal(config.host, "0.0.0.0");
  assert.equal(config.port, 4321);
  assert.equal(config.githubToken, "virtual-github-token");
  assert.equal(config.maxFileBytes, 2048);
  assert.throws(
    () => loadConfig({ MCP_ACCESS_TOKENS: "test-token", PORT: "0" }),
    /PORT 必须是正整数/,
  );
  assert.throws(
    () => loadConfig({ MCP_ACCESS_TOKENS: "test-token", MAX_FILE_BYTES: "1.5" }),
    /MAX_FILE_BYTES 必须是正整数/,
  );
});
