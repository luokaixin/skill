import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assertCommitSha,
  assertRelativeSkillPath,
  assertSkillName,
  detectMimeType,
  parseSkillFrontmatter,
} from "../src/skill-files.js";

test("skill 名称只接受小写字母、数字和单词间连字符", () => {
  for (const name of ["a", "skill2", "my-skill", "skill-2-test"]) {
    assert.doesNotThrow(() => assertSkillName(name));
  }

  for (const name of ["", "My-Skill", "my_skill", "-my-skill", "my--skill", "my/skill", "../skill"]) {
    assert.throws(() => assertSkillName(name), { code: "INVALID_SKILL_NAME" });
  }
});

test("关联文件 ref 只接受 40 位小写完整 commit SHA", () => {
  assert.doesNotThrow(() => assertCommitSha("0123456789abcdef0123456789abcdef01234567"));

  for (const ref of ["main", "abc123", "a".repeat(39), "a".repeat(41), "A".repeat(40), `g${"a".repeat(39)}`]) {
    assert.throws(() => assertCommitSha(ref), { code: "INVALID_COMMIT" });
  }
});

test("关联文件路径允许普通嵌套相对路径并拒绝穿越和跨平台绕过", () => {
  for (const path of ["SKILL.md", "references/note.txt", "assets/images/demo.png", "文件.txt"]) {
    assert.doesNotThrow(() => assertRelativeSkillPath(path));
  }

  for (const path of [
    "",
    "/etc/passwd",
    "../secret.txt",
    "references/../../secret.txt",
    "references/./note.txt",
    "references//note.txt",
    "references/",
    "references\\note.txt",
    "note.txt\0.txt",
  ]) {
    assert.throws(() => assertRelativeSkillPath(path), { code: "INVALID_FILE_PATH" }, path);
  }
});

test("frontmatter 校验目录名并清理 description 两端空白", () => {
  const markdown = [
    "---",
    "name: demo-skill",
    "description: '  用于测试的虚构 Skill  '",
    "---",
    "# Demo",
    "",
  ].join("\n");

  assert.deepEqual(parseSkillFrontmatter(markdown, "demo-skill"), {
    name: "demo-skill",
    description: "用于测试的虚构 Skill",
  });
});

test("frontmatter 拒绝缺失、YAML 错误、名称不一致和空描述", () => {
  const invalidMarkdown = [
    "# 没有 frontmatter",
    "---\nname: [\n---\n正文",
    "---\nname: other-skill\ndescription: 描述\n---\n正文",
    "---\nname: demo-skill\ndescription: '   '\n---\n正文",
    "---\nname: demo-skill\n---\n正文",
    "---\n- 不是对象\n---\n正文",
  ];

  for (const markdown of invalidMarkdown) {
    assert.throws(() => parseSkillFrontmatter(markdown, "demo-skill"), { code: "INVALID_SKILL" });
  }
});

test("MIME 检测区分文本、已知二进制和未知扩展名", () => {
  assert.deepEqual(detectMimeType("references/note.md"), {
    mimeType: "text/markdown",
    isText: true,
  });
  assert.deepEqual(detectMimeType("assets/pixel.PNG"), {
    mimeType: "image/png",
    isText: false,
  });
  assert.deepEqual(detectMimeType("assets/unknown.custom"), {
    mimeType: "application/octet-stream",
    isText: false,
  });
});
