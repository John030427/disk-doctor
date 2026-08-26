// disk-doctor core — 类型常量（对应 PLAN.md §4 的数据结构）
// 参考：guhcostan/windows-cleaner-cli (MIT) 的 Category/SafetyLevel 模型扩展而来。

export const DATA_TYPES = Object.freeze([
  "cache",
  "temporary",
  "logs",
  "runtime",
  "workspace-data",
  "user-data",
  "configuration",
  "model",
  "database",
  "system",
  "installer",
  "development",
  "unknown",
]);

export const CATEGORIES = Object.freeze([
  "windows",
  "browser",
  "application",
  "developer",
  "ai-agent",
  "user",
  "system",
  "unknown",
]);

// 四级风险（PLAN.md §6）：SAFE / REVIEW / MOVE / PROTECTED
export const RISKS = Object.freeze(["SAFE", "REVIEW", "MOVE", "PROTECTED"]);

export const RECOMMENDATIONS = Object.freeze(["delete", "review", "move", "keep"]);

// 风险 → 展示符号
export const RISK_ICON = Object.freeze({
  SAFE: "🟢",
  REVIEW: "🟡",
  MOVE: "🔵",
  PROTECTED: "🔴",
});

export const RISK_LABEL = Object.freeze({
  SAFE: "可以删除",
  REVIEW: "需要确认",
  MOVE: "建议迁移",
  PROTECTED: "不能删除",
});

export const RECOMMENDATION_LABEL = Object.freeze({
  delete: "delete",
  review: "review",
  move: "move",
  keep: "keep",
});
