export { scanDrive, DEFAULT_OPTS, topLevelDirs } from "./scanner.js";
export { analyzeScan } from "./analyze.js";
export { renderMarkdown, buildPayload, entryCard } from "./report.js";
export { resolveEntry, explainEntry } from "./resolver.js";
export { loadSnapshots, saveSnapshot, summarize } from "./snapshot.js";
export { diffSnapshots, renderDiffMarkdown, diffPayload } from "./diff.js";
export { formatSize } from "./format.js";
export { getVolumeCapacity } from "./capacity.js";
export {
  APP_TABLE, COMPONENT_RULES, PROTECTED_PATTERNS, USER_SUBDIR_SEMANTICS,
  normalizePath, resolveApplication, resolveUserSubdir, resolveProtected, matchComponentRule,
} from "./rules.js";
export { findWizTree, downloadWizTree, runWizTreeExport, parseWizTreeCsv } from "./wiztree.js";
export { walk } from "./walker.js";
export { RISKS, DATA_TYPES, CATEGORIES, RISK_ICON, RISK_LABEL } from "./types.js";