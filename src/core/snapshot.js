// disk-doctor core — 扫描快照持久化：每次扫描落盘，供下次对比
// 存储位置：$DSH_HOME/storages/disk-doctor-snapshots.json（进程重启不丢失）
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const MAX_HISTORY = 8; // 保留最近 8 次扫描

export function snapshotPath() {
  const home = process.env.DSH_HOME || path.join(os.homedir(), ".dsh");
  return path.join(home, "storages", "disk-doctor-snapshots.json");
}

/** 读取快照历史（可能不存在 → 空数组）。损坏时返回空数组并备份损坏文件。 */
export function loadSnapshots() {
  const file = snapshotPath();
  try {
    if (!fs.existsSync(file)) return [];
    const raw = fs.readFileSync(file, "utf8");
    const data = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data.filter((s) => s && typeof s.scannedAt === "string");
  } catch (e) {
    try { fs.renameSync(file, file + ".corrupt-" + Date.now()); } catch { /* ignore */ }
    return [];
  }
}

/** 把一次扫描结果写入快照历史（返回最新历史）。 */
export function saveSnapshot(scanSummary) {
  const file = snapshotPath();
  const history = loadSnapshots();
  history.push(scanSummary);
  const trimmed = history.slice(-MAX_HISTORY);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(trimmed, null, 1), "utf8");
  } catch { /* 写入失败不阻断扫描 */ }
  return trimmed;
}

/**
 * 从扫描/分析结果中提取快照摘要（小体积、只含对比所需字段）。
 * @param {object} analysis analyzeScan 的返回值
 */
export function summarize(analysis) {
  return {
    scannedAt: analysis.scannedAt,
    capacity: analysis.capacity,
    totals: analysis.totals,
    apps: analysis.apps.map((a) => ({ name: a.name, size: a.size, category: a.category })),
    entries: analysis.entries.map((e) => ({
      path: e.path,
      size: e.size,
      risk: e.risk,
      app: e.application?.name ?? null,
      appKey: e.application?.key ?? null,
      component: e.component,
    })),
    topFiles: analysis.topFiles.map((f) => ({
      path: f.path,
      size: f.size,
      name: f.name,
      app: f.application?.name ?? null,
      risk: f.risk,
    })),
  };
}