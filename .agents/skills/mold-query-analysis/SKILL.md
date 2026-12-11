---
name: mold-query-analysis
description: 查询模具平台的新模、我的任务、工序进度、延期和达成率时使用。适用于用户提供模号，或需要从机种、品号、品名找模具。
---

# 模具查询与分析

1. 模号明确时用 `search_molds({code})` 或 `get_mold_detail`。用机种、品号或品名时调用 `search_molds({q})`。用户找自己的工作时加 `mine: true`。
2. 关键词返回的是候选。列出模号、机种、品号和状态，让用户核对后再使用某一条；即使只有一条也遵循此流程。
3. 查询摘要列出模号、状态、进度、完成和延期工序数、数据截止日与详情链接。
4. 分析单模时调用 `get_mold_progress_summary`，报表分析用 `get_mold_achievement`，必要时读取 `mold-platform://metric-policy`。输出事实、待核实原因、建议。每条建议带模号、工序或统计区间。遇到缺值或空样本时说明缺失项。
