// disk-doctor core — 扫描差异对比：本次 vs 上次快照
// 重点回答：「比上次多了什么」，特别是新增的大文件/大目录。
import { formatSize } from "./format.js";

/**
 * 对比两次快照摘要（summarize 的输出）。
 * @param {object|null} prev 上次快照（可为 null → 返回空 diff）
 * @param {object} cur 本次快照
 */
export function diffSnapshots(prev, cur) {
  if (!prev) {
    return {
      hasBaseline: false,
      prevScannedAt: null,
      newEntries: [],
      grownEntries: [],
      shrunkEntries: [],
      removedEntries: [],
      newTopFiles: [],
      totalNewBytes: 0,
      totalGrownBytes: 0,
      totalShrunkBytes: 0,
    };
  }

  const prevEntry = new Map(prev.entries.map((e) => [e.path, e]));
  const curEntry = new Map(cur.entries.map((e) => [e.path, e]));
  const prevFiles = new Map(prev.topFiles.map((f) => [f.path, f]));
  const curFiles = new Map(cur.topFiles.map((f) => [f.path, f]));

  // 新增条目（本次有、上次无）
  const newEntries = [...curEntry.entries()]
    .filter(([p]) => !prevEntry.has(p))
    .map(([, e]) => e)
    .sort((a, b) => b.size - a.size);

  // 增长条目（同一路径，本次更大）
  const grownEntries = [];
  for (const [p, e] of curEntry) {
    const pv = prevEntry.get(p);
    if (pv && e.size > pv.size) {
      grownEntries.push({ ...e, delta: e.size - pv.size, prevSize: pv.size });
    }
  }
  grownEntries.sort((a, b) => b.delta - a.delta);

  // 缩小条目
  const shrunkEntries = [];
  for (const [p, e] of curEntry) {
    const pv = prevEntry.get(p);
    if (pv && e.size < pv.size) {
      shrunkEntries.push({ ...e, delta: pv.size - e.size, prevSize: pv.size });
    }
  }
  shrunkEntries.sort((a, b) => b.delta - a.delta);

  // 消失条目（上次有、本次无——用户清理掉的）
  const removedEntries = [...prevEntry.entries()]
    .filter(([p]) => !curEntry.has(p))
    .map(([, e]) => e)
    .sort((a, b) => b.size - a.size);

  // 新增的大文件（上次没有的）——「特别是大的」重点
  const newTopFiles = [...curFiles.entries()]
    .filter(([p]) => !prevFiles.has(p))
    .map(([, f]) => f)
    .sort((a, b) => b.size - a.size);

  const sum = (arr, k = "size") => arr.reduce((acc, e) => acc + (e[k] ?? e.size ?? 0), 0);

  return {
    hasBaseline: true,
    prevScannedAt: prev.scannedAt,
    newEntries,
    grownEntries,
    shrunkEntries,
    removedEntries,
    newTopFiles,
    totalNewBytes: sum(newEntries),
    totalNewFileBytes: sum(newTopFiles),
    totalGrownBytes: sum(grownEntries, "delta"),
    totalShrunkBytes: sum(shrunkEntries, "delta") + sum(removedEntries),
  };
}

/** 渲染差异 Markdown 片段（供完整报告嵌入）。 */
export function renderDiffMarkdown(diff) {
  const L = [];
  const prevTime = diff.prevScannedAt ? new Date(diff.prevScannedAt).toLocaleString() : "";
  L.push(`## 📈 较上次扫描的变化${prevTime ? `（上次：${prevTime}）` : ""}`);
  L.push("");

  if (!diff.hasBaseline) {
    L.push("> 这是第一次扫描（基线）。下次扫描时将自动对比，显示新增/增长/清理的条目。");
    L.push("");
    return L.join("\n");
  }

  // 新增的大文件（重点）
  if (diff.newTopFiles.length) {
    L.push(`### 🆕 新增的大文件（${diff.newTopFiles.length} 个，合计 ${formatSize(diff.totalNewFileBytes)}）`);
    L.push("");
    for (const f of diff.newTopFiles.slice(0, 15)) {
      L.push(`- 🆕 ${formatSize(f.size)}　${f.name}（${f.app ?? "未识别"}）\`${f.path}\``);
    }
    if (diff.newTopFiles.length > 15) L.push(`- … 共 ${diff.newTopFiles.length} 个`);
    L.push("");
  }

  // 新增目录
  if (diff.newEntries.length) {
    L.push(`### 🆕 新增的目录/占用（${diff.newEntries.length} 项，合计 ${formatSize(diff.totalNewBytes)}）`);
    L.push("");
    for (const e of diff.newEntries.slice(0, 10)) {
      L.push(`- 🆕 ${e.sizeText ?? formatSize(e.size)}　${e.app ? e.app + " · " : ""}${e.component ?? e.path} \`${e.path}\``);
    }
    if (diff.newEntries.length > 10) L.push(`- … 共 ${diff.newEntries.length} 项`);
    L.push("");
  }

  // 增长
  if (diff.grownEntries.length) {
    L.push(`### 📈 增长最多的占用（合计 ${formatSize(diff.totalGrownBytes)}）`);
    L.push("");
    for (const e of diff.grownEntries.slice(0, 10)) {
      L.push(`- 📈 +${formatSize(e.delta)}（${formatSize(e.prevSize)} → ${formatSize(e.size)}）　${e.app ? e.app + " · " : ""}${e.component ?? e.path}`);
    }
    if (diff.grownEntries.length > 10) L.push(`- … 共 ${diff.grownEntries.length} 项`);
    L.push("");
  }

  // 清理/缩小（用户上周删的会显示在这里）
  if (diff.shrunkEntries.length || diff.removedEntries.length) {
    L.push(`### 🧹 已清理/缩小的占用（合计 ${formatSize(diff.totalShrunkBytes)}）`);
    L.push("");
    for (const e of diff.removedEntries.slice(0, 5)) {
      L.push(`- 🗑️ -${formatSize(e.size)}　${e.app ? e.app + " · " : ""}${e.component ?? e.path}（已移除）`);
    }
    for (const e of diff.shrunkEntries.slice(0, 5)) {
      L.push(`- 📉 -${formatSize(e.delta)}（${formatSize(e.prevSize)} → ${formatSize(e.size)}）　${e.app ? e.app + " · " : ""}${e.component ?? e.path}`);
    }
    L.push("");
  }

  const net = diff.totalNewBytes + diff.totalGrownBytes - diff.totalShrunkBytes;
  L.push(`**净变化：${net >= 0 ? "+" : ""}${formatSize(net)}**`);
  L.push("");
  return L.join("\n");
}

/** 差异的紧凑 JSON（供面板/工具 payload）。 */
export function diffPayload(diff) {
  return {
    hasBaseline: diff.hasBaseline,
    prevScannedAt: diff.prevScannedAt,
    totalNewText: formatSize(diff.totalNewBytes),
    totalGrownText: formatSize(diff.totalGrownBytes),
    totalShrunkText: formatSize(diff.totalShrunkBytes),
    newTopFiles: diff.newTopFiles.slice(0, 15).map((f) => ({
      name: f.name, sizeText: formatSize(f.size), app: f.app, path: f.path,
    })),
    newEntries: diff.newEntries.slice(0, 10).map((e) => ({
      app: e.app, component: e.component, sizeText: formatSize(e.size), path: e.path,
    })),
    grownEntries: diff.grownEntries.slice(0, 10).map((e) => ({
      app: e.app, component: e.component, deltaText: "+" + formatSize(e.delta), path: e.path,
    })),
  };
}