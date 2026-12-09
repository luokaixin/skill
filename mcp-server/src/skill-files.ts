import { parse } from "yaml";
import { GatewayError } from "./errors.js";

export const SKILL_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const COMMIT_SHA_PATTERN = /^[0-9a-f]{40}$/;

const TEXT_MIME_TYPES: Record<string, string> = {
  ".css": "text/css",
  ".csv": "text/csv",
  ".html": "text/html",
  ".js": "text/javascript",
  ".json": "application/json",
  ".md": "text/markdown",
  ".mjs": "text/javascript",
  ".py": "text/x-python",
  ".sh": "text/x-shellscript",
  ".svg": "image/svg+xml",
  ".toml": "application/toml",
  ".ts": "text/x-typescript",
  ".txt": "text/plain",
  ".xml": "application/xml",
  ".yaml": "application/yaml",
  ".yml": "application/yaml",
};

const BINARY_MIME_TYPES: Record<string, string> = {
  ".gif": "image/gif",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".webp": "image/webp",
  ".zip": "application/zip",
};

export interface SkillFrontmatter {
  name: string;
  description: string;
}

export function assertSkillName(name: string): void {
  if (!SKILL_NAME_PATTERN.test(name)) {
    throw new GatewayError(400, "INVALID_SKILL_NAME", "skill 名称格式无效");
  }
}

export function assertCommitSha(ref: string): void {
  if (!COMMIT_SHA_PATTERN.test(ref)) {
    throw new GatewayError(400, "INVALID_COMMIT", "关联文件必须使用完整 commit SHA");
  }
}

/** 只允许 skill 目录内的普通相对路径，阻止穿越和跨平台路径绕过。 */
export function assertRelativeSkillPath(path: string): void {
  const segments = path.split("/");
  if (
    !path ||
    path.startsWith("/") ||
    path.includes("\\") ||
    path.includes("\0") ||
    path.endsWith("/") ||
    segments.some((segment) => !segment || segment === "." || segment === "..")
  ) {
    throw new GatewayError(400, "INVALID_FILE_PATH", "文件路径无效");
  }
}

export function parseSkillFrontmatter(markdown: string, expectedName: string): SkillFrontmatter {
  const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match || match[1] === undefined) {
    throw new GatewayError(422, "INVALID_SKILL", `${expectedName} 缺少有效 frontmatter`);
  }

  let data: unknown;
  try {
    data = parse(match[1]);
  } catch {
    throw new GatewayError(422, "INVALID_SKILL", `${expectedName} frontmatter 无法解析`);
  }

  if (typeof data !== "object" || data === null) {
    throw new GatewayError(422, "INVALID_SKILL", `${expectedName} frontmatter 无效`);
  }

  const { name, description } = data as Record<string, unknown>;
  if (name !== expectedName || !SKILL_NAME_PATTERN.test(expectedName)) {
    throw new GatewayError(422, "INVALID_SKILL", `${expectedName} 目录名与 name 不一致`);
  }
  if (typeof description !== "string" || !description.trim()) {
    throw new GatewayError(422, "INVALID_SKILL", `${expectedName} 缺少 description`);
  }

  return { name: expectedName, description: description.trim() };
}

export function detectMimeType(path: string): { mimeType: string; isText: boolean } {
  const extension = path.slice(path.lastIndexOf(".")).toLowerCase();
  const textMimeType = TEXT_MIME_TYPES[extension];
  if (textMimeType) {
    return { mimeType: textMimeType, isText: true };
  }

  return {
    mimeType: BINARY_MIME_TYPES[extension] ?? "application/octet-stream",
    isText: false,
  };
}
