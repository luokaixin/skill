import { GatewayError } from "./errors.js";
import {
  assertCommitSha,
  assertRelativeSkillPath,
  assertSkillName,
  COMMIT_SHA_PATTERN,
  detectMimeType,
  parseSkillFrontmatter,
  SKILL_NAME_PATTERN,
} from "./skill-files.js";
import {
  DEFAULT_REF,
  SOURCE_REPOSITORY,
  type SkillFileDescriptor,
  type SkillFileResult,
  type SkillListResult,
  type SkillResult,
  type SkillSource,
  type SkillSummary,
} from "./types.js";

interface GitHubTreeEntry {
  path: string;
  mode: string;
  type: string;
  sha: string;
  size?: number;
}

interface GitHubTreeResponse {
  tree: GitHubTreeEntry[];
  truncated: boolean;
}

interface GitHubContentResponse {
  type: string;
  encoding: string;
  content: string;
  size: number;
}

interface GitHubCommitResponse {
  sha: string;
}

export interface GitHubSkillSourceOptions {
  githubToken?: string;
  maxFileBytes: number;
  fetchImpl?: typeof fetch;
}

const API_ROOT = "https://api.github.com";
const REPOSITORY_ROOT = `${API_ROOT}/repos/${SOURCE_REPOSITORY}`;
const SKILL_FILE = "SKILL.md";
const GITHUB_REQUEST_TIMEOUT_MS = 10_000;
const NON_SKILL_DIRECTORIES = new Set(["bootstrap", "dist", "mcp-server", "scripts"]);

function assertPublishableSkillName(name: string): void {
  assertSkillName(name);
  if (NON_SKILL_DIRECTORIES.has(name)) {
    throw new GatewayError(404, "SKILL_NOT_FOUND", `skill 不存在: ${name}`);
  }
}

function encodePath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

/** 固定读取 luokaixin/skill，不允许工具调用方替换仓库。 */
export class GitHubSkillSource implements SkillSource {
  private readonly fetchImpl: typeof fetch;
  private readonly githubToken?: string;
  private readonly maxFileBytes: number;
  private readonly treeCache = new Map<string, GitHubTreeEntry[]>();
  private readonly contentCache = new Map<string, Buffer>();
  private mainEtag?: string;
  private mainCommit?: string;

  constructor(options: GitHubSkillSourceOptions) {
    this.githubToken = options.githubToken;
    this.maxFileBytes = options.maxFileBytes;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async listSkills(): Promise<SkillListResult> {
    const sourceCommit = await this.resolveMain();
    const tree = await this.getTree(sourceCommit);
    const skillEntries = tree.filter((entry) => {
      const segments = entry.path.split("/");
      return (
        entry.type === "blob" &&
        entry.mode !== "120000" &&
        segments.length === 2 &&
        segments[1] === SKILL_FILE &&
        !NON_SKILL_DIRECTORIES.has(segments[0] ?? "")
      );
    });

    const skills: SkillSummary[] = [];
    for (const entry of skillEntries) {
      const name = entry.path.slice(0, -`/${SKILL_FILE}`.length);
      if (!SKILL_NAME_PATTERN.test(name)) {
        console.warn(`忽略名称无效的 skill 目录: ${name}`);
        continue;
      }

      try {
        const markdown = await this.readSkillMarkdown(name, sourceCommit);
        const frontmatter = parseSkillFrontmatter(markdown, name);
        const files = this.skillFiles(tree, name);
        skills.push({
          name,
          description: frontmatter.description,
          fileCount: files.length,
        });
      } catch (error) {
        if (error instanceof GatewayError && error.statusCode === 422) {
          console.warn(`忽略未通过校验的 skill: ${name}`);
          continue;
        }
        throw error;
      }
    }

    skills.sort((left, right) => left.name.localeCompare(right.name));
    return {
      sourceRepository: SOURCE_REPOSITORY,
      sourceRef: DEFAULT_REF,
      sourceCommit,
      skills,
    };
  }

  async getSkill(name: string, ref: string = DEFAULT_REF): Promise<SkillResult> {
    assertPublishableSkillName(name);
    const sourceCommit = await this.resolveRef(ref);
    const tree = await this.getTree(sourceCommit);
    const skillEntry = tree.find(
      (entry) => entry.path === `${name}/${SKILL_FILE}` && entry.type === "blob" && entry.mode !== "120000",
    );
    if (!skillEntry) {
      throw new GatewayError(404, "SKILL_NOT_FOUND", `skill 不存在: ${name}`);
    }

    const markdown = await this.readSkillMarkdown(name, sourceCommit);
    const frontmatter = parseSkillFrontmatter(markdown, name);
    return {
      name,
      description: frontmatter.description,
      markdown,
      files: this.skillFiles(tree, name),
      sourceRepository: SOURCE_REPOSITORY,
      sourceRef: ref,
      sourceCommit,
      sourceUrl: `https://github.com/${SOURCE_REPOSITORY}/tree/${sourceCommit}/${encodePath(name)}`,
    };
  }

  async getSkillFile(name: string, path: string, ref: string): Promise<SkillFileResult> {
    assertPublishableSkillName(name);
    assertRelativeSkillPath(path);
    assertCommitSha(ref);

    // 先验证目标仍是已发布且 frontmatter 合法的 skill，不能借文件接口读取无效目录。
    await this.getSkill(name, ref);
    const tree = await this.getTree(ref);
    const fullPath = `${name}/${path}`;
    const entry = tree.find((candidate) => candidate.path === fullPath && candidate.type === "blob");
    if (!entry || entry.mode === "120000") {
      throw new GatewayError(404, "FILE_NOT_FOUND", "关联文件不存在或不受支持");
    }
    if ((entry.size ?? 0) > this.maxFileBytes) {
      throw new GatewayError(413, "FILE_TOO_LARGE", "关联文件超过大小限制");
    }

    const content = await this.getFileContent(fullPath, ref);
    const { mimeType, isText } = detectMimeType(path);
    return {
      name,
      path,
      mimeType,
      size: content.byteLength,
      isText,
      content,
      sourceRepository: SOURCE_REPOSITORY,
      sourceCommit: ref,
      sourceUrl: `https://github.com/${SOURCE_REPOSITORY}/blob/${ref}/${encodePath(fullPath)}`,
    };
  }

  /** main 使用 ETag 条件请求，既检查最新版本，也降低 GitHub 配额消耗。 */
  private async resolveMain(): Promise<string> {
    const headers = this.githubHeaders();
    if (this.mainEtag) {
      headers["If-None-Match"] = this.mainEtag;
    }

    const response = await this.fetchImpl(`${REPOSITORY_ROOT}/commits/${DEFAULT_REF}`, {
      headers,
      signal: AbortSignal.timeout(GITHUB_REQUEST_TIMEOUT_MS),
    });
    if (response.status === 304 && this.mainCommit) {
      return this.mainCommit;
    }
    if (!response.ok) {
      throw this.githubError(response.status);
    }

    const data = (await response.json()) as GitHubCommitResponse;
    this.assertRemoteCommit(data.sha);
    const etag = response.headers.get("etag");
    if (etag) {
      this.mainEtag = etag;
    }
    this.mainCommit = data.sha;
    return data.sha;
  }

  private async resolveRef(ref: string): Promise<string> {
    if (ref === DEFAULT_REF) {
      return this.resolveMain();
    }
    if (COMMIT_SHA_PATTERN.test(ref)) {
      return ref;
    }
    if (!ref || ref.length > 200 || /[\u0000-\u0020]/.test(ref)) {
      throw new GatewayError(400, "INVALID_REF", "Git ref 格式无效");
    }

    const data = await this.request<GitHubCommitResponse>(`/commits/${encodePath(ref)}`);
    this.assertRemoteCommit(data.sha);
    return data.sha;
  }

  private async getTree(commit: string): Promise<GitHubTreeEntry[]> {
    assertCommitSha(commit);
    const cached = this.treeCache.get(commit);
    if (cached) {
      return cached;
    }

    const data = await this.request<GitHubTreeResponse>(`/git/trees/${commit}?recursive=1`);
    if (data.truncated) {
      throw new GatewayError(502, "TREE_TRUNCATED", "GitHub 返回的文件树不完整");
    }
    if (this.treeCache.size >= 20) {
      this.treeCache.clear();
    }
    this.treeCache.set(commit, data.tree);
    return data.tree;
  }

  private async readSkillMarkdown(name: string, commit: string): Promise<string> {
    const content = await this.getFileContent(`${name}/${SKILL_FILE}`, commit);
    return content.toString("utf8");
  }

  private skillFiles(tree: GitHubTreeEntry[], name: string): SkillFileDescriptor[] {
    const prefix = `${name}/`;
    return tree
      .filter(
        (entry) =>
          entry.path.startsWith(prefix) &&
          entry.path.length > prefix.length &&
          entry.type === "blob" &&
          entry.mode !== "120000",
      )
      .map((entry) => ({
        path: entry.path.slice(prefix.length),
        size: entry.size ?? 0,
        mimeType: detectMimeType(entry.path).mimeType,
      }))
      .sort((left, right) => left.path.localeCompare(right.path));
  }

  private async getFileContent(path: string, commit: string): Promise<Buffer> {
    const cacheKey = `${commit}:${path}`;
    const cached = this.contentCache.get(cacheKey);
    if (cached) {
      return cached;
    }

    const data = await this.request<GitHubContentResponse>(
      `/contents/${encodePath(path)}?ref=${commit}`,
    );
    if (data.type !== "file" || data.encoding !== "base64" || typeof data.content !== "string") {
      throw new GatewayError(502, "INVALID_GITHUB_CONTENT", "GitHub 返回了不支持的内容格式");
    }
    if (data.size > this.maxFileBytes) {
      throw new GatewayError(413, "FILE_TOO_LARGE", "文件超过大小限制");
    }

    const content = Buffer.from(data.content, "base64");
    if (content.byteLength > this.maxFileBytes) {
      throw new GatewayError(413, "FILE_TOO_LARGE", "文件超过大小限制");
    }
    if (this.contentCache.size >= 200) {
      this.contentCache.clear();
    }
    this.contentCache.set(cacheKey, content);
    return content;
  }

  private async request<T>(path: string): Promise<T> {
    const response = await this.fetchImpl(`${REPOSITORY_ROOT}${path}`, {
      headers: this.githubHeaders(),
      signal: AbortSignal.timeout(GITHUB_REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw this.githubError(response.status);
    }
    return (await response.json()) as T;
  }

  private githubHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: "application/vnd.github+json",
      "User-Agent": "skill-gateway-mcp/0.1",
      "X-GitHub-Api-Version": "2022-11-28",
    };
    if (this.githubToken) {
      headers.Authorization = `Bearer ${this.githubToken}`;
    }
    return headers;
  }

  private githubError(status: number): GatewayError {
    if (status === 404) {
      return new GatewayError(404, "GITHUB_NOT_FOUND", "远端资源不存在");
    }
    if (status === 403 || status === 429 || status >= 500) {
      return new GatewayError(503, "GITHUB_UNAVAILABLE", "GitHub 暂时不可用或请求受限");
    }
    return new GatewayError(502, "GITHUB_ERROR", "GitHub 内容读取失败");
  }

  private assertRemoteCommit(sha: string): void {
    if (!COMMIT_SHA_PATTERN.test(sha)) {
      throw new GatewayError(502, "INVALID_GITHUB_COMMIT", "GitHub 返回了无效 commit");
    }
  }
}
