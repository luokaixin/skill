import assert from "node:assert/strict";
import { test } from "node:test";
import { GitHubSkillSource } from "../src/github.js";

const COMMIT = "a".repeat(40);
const REPOSITORY_API_ROOT = "https://api.github.com/repos/luokaixin/skill";
const DEMO_MARKDOWN = [
  "---",
  "name: demo-skill",
  "description: 虚构演示 Skill",
  "---",
  "# Demo Skill",
  "",
  "仅用于自动化测试。",
  "",
].join("\n");

interface MockTreeEntry {
  path: string;
  mode: string;
  type: string;
  sha: string;
  size?: number;
}

function jsonResponse(body: unknown, status = 200, etag?: string): Response {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (etag) {
    headers.set("ETag", etag);
  }
  return new Response(JSON.stringify(body), { status, headers });
}

function treeEntry(path: string, size = 1, mode = "100644"): MockTreeEntry {
  return { path, mode, type: "blob", sha: `virtual-sha-for-${path}`, size };
}

/** 内存 GitHub 替身：记录所有请求，且不为意外路由提供网络回退。 */
class MockGitHub {
  mainCommit = COMMIT;
  mainEtag?: string;
  tree: MockTreeEntry[] = [];
  readonly requests: Array<{ url: string; headers: Headers }> = [];
  private readonly contents = new Map<string, Buffer>();

  setContent(path: string, content: string | Buffer, commit = this.mainCommit): void {
    this.contents.set(`${commit}:${path}`, Buffer.isBuffer(content) ? content : Buffer.from(content));
  }

  source(maxFileBytes = 1024): GitHubSkillSource {
    return new GitHubSkillSource({
      githubToken: "virtual-github-token",
      maxFileBytes,
      fetchImpl: this.fetchImpl,
    });
  }

  readonly fetchImpl: typeof fetch = async (input, init) => {
    const rawUrl = input instanceof Request ? input.url : String(input);
    const url = new URL(rawUrl);
    const headers = new Headers(init?.headers);
    this.requests.push({ url: rawUrl, headers });

    // 每个请求都必须指向固定仓库，不能访问真实或其他 GitHub 仓库。
    const repositoryPath = "/repos/luokaixin/skill";
    assert.equal(url.origin, "https://api.github.com");
    assert.ok(url.pathname.startsWith(`${repositoryPath}/`), rawUrl);
    const route = url.pathname.slice(repositoryPath.length);

    if (route === "/commits/main") {
      if (this.mainEtag && headers.get("If-None-Match") === this.mainEtag) {
        return new Response(null, { status: 304 });
      }
      return jsonResponse({ sha: this.mainCommit }, 200, this.mainEtag);
    }

    if (route === `/git/trees/${this.mainCommit}`) {
      assert.equal(url.searchParams.get("recursive"), "1");
      return jsonResponse({ tree: this.tree, truncated: false });
    }

    if (route.startsWith("/contents/")) {
      const path = route
        .slice("/contents/".length)
        .split("/")
        .map(decodeURIComponent)
        .join("/");
      const ref = url.searchParams.get("ref");
      assert.ok(ref, "文件请求必须携带 commit ref");
      const content = this.contents.get(`${ref}:${path}`);
      if (!content) {
        return jsonResponse({ message: "virtual content not found" }, 404);
      }
      return jsonResponse({
        type: "file",
        encoding: "base64",
        content: content.toString("base64"),
        size: content.byteLength,
      });
    }

    throw new Error(`测试中出现未预期的 GitHub 请求: ${rawUrl}`);
  };
}

function createDemoMock(): MockGitHub {
  const mock = new MockGitHub();
  mock.tree = [
    treeEntry("demo-skill/SKILL.md", Buffer.byteLength(DEMO_MARKDOWN)),
    treeEntry("demo-skill/references/note.txt", Buffer.byteLength("虚构参考文本")),
    treeEntry("demo-skill/assets/pixel.png", 4),
    treeEntry("demo-skill/assets/shortcut.md", 20, "120000"),
    treeEntry("other-skill/references/not-listed.txt", 5),
    { path: "demo-skill/references", mode: "040000", type: "tree", sha: "virtual-tree" },
  ];
  mock.setContent("demo-skill/SKILL.md", DEMO_MARKDOWN);
  mock.setContent("demo-skill/references/note.txt", "虚构参考文本");
  mock.setContent("demo-skill/assets/pixel.png", Buffer.from([0, 1, 2, 255]));
  return mock;
}

test("list_skills 固定读取仓库并将 main 解析为完整 commit，后续使用 ETag", async () => {
  const mock = createDemoMock();
  mock.mainEtag = '"virtual-main-etag"';
  const source = mock.source();

  const first = await source.listSkills();
  const second = await source.listSkills();

  assert.equal(first.sourceRepository, "luokaixin/skill");
  assert.equal(first.sourceRef, "main");
  assert.equal(first.sourceCommit, COMMIT);
  assert.deepEqual(second, first);
  assert.equal(mock.requests[0]?.url, `${REPOSITORY_API_ROOT}/commits/main`);
  assert.equal(mock.requests[0]?.headers.get("Authorization"), "Bearer virtual-github-token");
  assert.ok(mock.requests.every((request) => request.url.startsWith(`${REPOSITORY_API_ROOT}/`)));

  const mainRequests = mock.requests.filter((request) => new URL(request.url).pathname.endsWith("/commits/main"));
  assert.equal(mainRequests.length, 2);
  assert.equal(mainRequests[1]?.headers.get("If-None-Match"), '"virtual-main-etag"');
  assert.equal(mock.requests.filter((request) => request.url.includes("/git/trees/")).length, 1);
});

test("list_skills 只返回轻量元数据，排序并排除名称或 frontmatter 无效的 Skill", async (t) => {
  t.mock.method(console, "warn", () => {});
  const mock = new MockGitHub();
  mock.tree = [
    treeEntry("zeta-skill/SKILL.md"),
    treeEntry("alpha-skill/SKILL.md"),
    treeEntry("alpha-skill/references/note.txt"),
    treeEntry("broken-skill/SKILL.md"),
    treeEntry("Invalid_Name/SKILL.md"),
  ];
  mock.setContent("zeta-skill/SKILL.md", "---\nname: zeta-skill\ndescription: Zeta 描述\n---\n正文");
  mock.setContent("alpha-skill/SKILL.md", "---\nname: alpha-skill\ndescription: Alpha 描述\n---\n正文");
  mock.setContent("broken-skill/SKILL.md", "---\nname: other-name\ndescription: 名称不一致\n---\n正文");

  const result = await mock.source().listSkills();

  assert.deepEqual(result.skills, [
    { name: "alpha-skill", description: "Alpha 描述", fileCount: 2 },
    { name: "zeta-skill", description: "Zeta 描述", fileCount: 1 },
  ]);
  assert.equal("markdown" in result, false);
  assert.ok(result.skills.every((skill) => "markdown" in skill === false));
  assert.equal(mock.requests.some((request) => request.url.includes("Invalid_Name")), false);
});

test("基础设施目录和符号链接 SKILL.md 不进入发布范围", async () => {
  const mock = new MockGitHub();
  mock.tree = [
    treeEntry("mcp-server/SKILL.md"),
    treeEntry("bootstrap/SKILL.md"),
    treeEntry("linked-skill/SKILL.md", 1, "120000"),
  ];

  const source = mock.source();
  const result = await source.listSkills();

  assert.deepEqual(result.skills, []);
  assert.equal(mock.requests.some((request) => request.url.includes("/contents/")), false);
  await assert.rejects(source.getSkill("mcp-server"), { code: "SKILL_NOT_FOUND" });
});

test("GitHub 返回非法 main commit 时在读取文件树前报错", async () => {
  const mock = createDemoMock();
  mock.mainCommit = "not-a-full-sha";

  await assert.rejects(mock.source().listSkills(), { code: "INVALID_GITHUB_COMMIT" });
  assert.equal(mock.requests.length, 1);
  assert.equal(mock.requests[0]?.url, `${REPOSITORY_API_ROOT}/commits/main`);
});

test("get_skill 返回正文和完整文件清单，并排除符号链接及其他 Skill 文件", async () => {
  const mock = createDemoMock();

  const result = await mock.source().getSkill("demo-skill");

  assert.equal(result.name, "demo-skill");
  assert.equal(result.description, "虚构演示 Skill");
  assert.equal(result.markdown, DEMO_MARKDOWN);
  assert.equal(result.sourceCommit, COMMIT);
  assert.equal(result.sourceUrl, `https://github.com/luokaixin/skill/tree/${COMMIT}/demo-skill`);
  const paths = result.files.map((file) => file.path);
  assert.deepEqual(new Set(paths), new Set(["SKILL.md", "references/note.txt", "assets/pixel.png"]));
  assert.equal(paths.length, 3);
  assert.deepEqual(paths, [...paths].sort((left, right) => left.localeCompare(right)));
  assert.deepEqual(result.files.find((file) => file.path === "references/note.txt"), {
    path: "references/note.txt",
    size: Buffer.byteLength("虚构参考文本"),
    mimeType: "text/plain",
  });
  assert.equal(paths.includes("assets/shortcut.md"), false);
  assert.equal(paths.some((path) => path.includes("other-skill")), false);
});

test("get_skill_file 使用 get_skill 返回的同一 commit 读取文本文件", async () => {
  const mock = createDemoMock();
  const source = mock.source();
  const skill = await source.getSkill("demo-skill");
  const requestCountAfterSkill = mock.requests.length;

  const file = await source.getSkillFile("demo-skill", "references/note.txt", skill.sourceCommit);

  assert.equal(file.sourceCommit, skill.sourceCommit);
  assert.equal(file.content.toString("utf8"), "虚构参考文本");
  assert.equal(file.isText, true);
  assert.equal(file.mimeType, "text/plain");
  assert.equal(file.sourceUrl, `https://github.com/luokaixin/skill/blob/${COMMIT}/demo-skill/references/note.txt`);
  const fileRequests = mock.requests.slice(requestCountAfterSkill);
  assert.equal(fileRequests.some((request) => request.url.includes("/commits/main")), false);
  // 文件树可复用 get_skill 缓存；若发起新请求，仍必须固定到同一 commit。
  assert.ok(
    fileRequests.every(
      (request) => !request.url.includes("/git/trees/") || request.url.includes(`/git/trees/${COMMIT}`),
    ),
  );
  assert.ok(fileRequests.some((request) => request.url.includes(`?ref=${COMMIT}`)));
});

test("路径穿越和非法路径在发出任何 GitHub 请求前被拒绝", async () => {
  const mock = createDemoMock();
  const source = mock.source();

  for (const path of ["../secret.txt", "/etc/passwd", "assets/../../secret.txt", "assets\\secret.txt"]) {
    await assert.rejects(source.getSkillFile("demo-skill", path, COMMIT), { code: "INVALID_FILE_PATH" });
  }
  assert.equal(mock.requests.length, 0);
});

test("get_skill_file 在非完整 SHA 下于发出任何 GitHub 请求前被拒绝", async () => {
  const mock = createDemoMock();
  const source = mock.source();

  for (const ref of ["main", COMMIT.slice(0, 39), COMMIT.toUpperCase()]) {
    await assert.rejects(source.getSkillFile("demo-skill", "references/note.txt", ref), { code: "INVALID_COMMIT" });
  }
  assert.equal(mock.requests.length, 0);
});

test("get_skill_file 拒绝符号链接且不请求链接内容", async () => {
  const mock = createDemoMock();
  mock.setContent("demo-skill/assets/shortcut.md", "不应被读取");

  await assert.rejects(
    mock.source().getSkillFile("demo-skill", "assets/shortcut.md", COMMIT),
    { code: "FILE_NOT_FOUND" },
  );
  assert.equal(mock.requests.some((request) => request.url.includes("/contents/demo-skill/assets/shortcut.md")), false);
});

test("文件清单声明超限时在请求正文前返回 FILE_TOO_LARGE", async () => {
  const mock = createDemoMock();
  const maxFileBytes = Buffer.byteLength(DEMO_MARKDOWN);
  mock.tree.push(treeEntry("demo-skill/assets/too-large.bin", maxFileBytes + 1));
  mock.setContent("demo-skill/assets/too-large.bin", Buffer.alloc(maxFileBytes + 1));

  await assert.rejects(
    mock.source(maxFileBytes).getSkillFile("demo-skill", "assets/too-large.bin", COMMIT),
    { code: "FILE_TOO_LARGE" },
  );
  assert.equal(mock.requests.some((request) => request.url.includes("/contents/demo-skill/assets/too-large.bin")), false);
});

test("GitHub 文件正文声明超限时同样返回 FILE_TOO_LARGE", async () => {
  const mock = createDemoMock();
  const maxFileBytes = Buffer.byteLength(DEMO_MARKDOWN);
  mock.tree.push(treeEntry("demo-skill/assets/too-large.bin", 1));
  mock.setContent("demo-skill/assets/too-large.bin", Buffer.alloc(maxFileBytes + 1));

  await assert.rejects(
    mock.source(maxFileBytes).getSkillFile("demo-skill", "assets/too-large.bin", COMMIT),
    { code: "FILE_TOO_LARGE" },
  );
});
