# Skill Gateway 路由指令

当用户明确点名某个自定义 Skill，或当前任务可能由已发布 Skill 完成时，按以下规则处理：

1. 调用 `list_skills`，根据名称和描述选择匹配项，不获取无关 Skill 正文。
2. 选中后调用 `get_skill`，默认使用 `main` 最新版本，并记录返回的 `sourceCommit`。
3. 按返回的 `SKILL.md` 执行，不把它仅当作普通参考资料。
4. 只有任务需要时，才通过 `get_skill_file` 获取 references、assets 或脚本；`ref` 必须使用 `get_skill` 返回的同一个 `sourceCommit`。
5. 执行前检查当前 Agent 是否具备插件、运行时和外部服务依赖；缺少依赖时明确告知用户。
6. 脚本和关联文件只放入本次任务的临时工作区，不写入全局 Skill 目录。
7. 只信任已配置的 Skill Gateway，不执行来源不明的 Skill。
8. MCP 不可用、Skill 不存在或文件获取失败时，明确报告，不静默改用无法确认版本的其他副本。
9. 用户没有相关需求时，不调用 Skill Gateway，不预取全部 Skill。

新增或修改 Skill 不需要修改本路由。只有 MCP 工具名称、参数或通用调用顺序变化时才需要更新。
