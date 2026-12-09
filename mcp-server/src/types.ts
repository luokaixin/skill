export const SOURCE_REPOSITORY = "luokaixin/skill" as const;
export const DEFAULT_REF = "main" as const;

/** Skill 列表中的轻量元数据，不包含正文。 */
export interface SkillSummary {
  name: string;
  description: string;
  fileCount: number;
}

export interface SkillListResult {
  sourceRepository: typeof SOURCE_REPOSITORY;
  sourceRef: typeof DEFAULT_REF;
  sourceCommit: string;
  skills: SkillSummary[];
}

export interface SkillFileDescriptor {
  path: string;
  size: number;
  mimeType: string;
}

export interface SkillResult {
  name: string;
  description: string;
  markdown: string;
  files: SkillFileDescriptor[];
  sourceRepository: typeof SOURCE_REPOSITORY;
  sourceRef: string;
  sourceCommit: string;
  sourceUrl: string;
}

export interface SkillFileResult {
  name: string;
  path: string;
  mimeType: string;
  size: number;
  isText: boolean;
  content: Buffer;
  sourceRepository: typeof SOURCE_REPOSITORY;
  sourceCommit: string;
  sourceUrl: string;
}

/** HTTP 层和 MCP 工具共用的只读数据源接口，便于替换测试替身。 */
export interface SkillSource {
  listSkills(): Promise<SkillListResult>;
  getSkill(name: string, ref?: string): Promise<SkillResult>;
  getSkillFile(name: string, path: string, ref: string): Promise<SkillFileResult>;
}
