// disk-doctor core — 分析管道：候选条目筛选 → 解析分类 → 应用聚合 → 报告数据
import { resolveEntry } from "./resolver.js";
import { normalizePath, pathSegments, resolveApplication } from "./rules.js";
import { formatSize } from "./format.js";

/**
 * 分析扫描结果，生成分类条目与应用聚合。
 * @param {object} scan scanDrive() 的返回值
 * @param {{bigDirBytes?:number, knownDirBytes?:number, maxEntries?:number}} opts
 */
export function analyzeScan(scan, opts = {}) {
  const bigDirBytes = opts.bigDirBytes ?? 500 * 1024 * 1024;
  const knownDirBytes = opts.knownDirBytes ?? 40 * 1024 * 1024;
  const maxEntries = opts.maxEntries ?? 140;

  // 1) 候选筛选
  // 层级语义（segments 为规范化路径片段）：
  //   [c:]                           → 盘根（聚合锚点，不作为条目）
  //   [c:, <top>]                    → C:\顶层
  //   [c:, users]                    → 用户根（锚点）
  //   [c:, users, <name>]            → 用户主目录（锚点，其下子目录按需成条目）
  //   [c:, users, <name>, <sub>]     → 用户主目录子目录（Downloads/.codex/AppData…）
  //   [c:, users, <name>, appdata]   → AppData 根（锚点）
  //   …/appdata/{local,roaming,locallow} → AppData 子根（锚点）
  //   …/appdata/{…}/<app>            → 应用目录
  //   其余层级                          → 仅当达到 bigDirBytes
  const candidates = [];
  for (const d of scan.allDirs) {
    const n = normalizePath(d.path);
    const seg = pathSegments(n);
    const size = d.size;
    if (size <= 0) continue;
    const isAnchor =
      seg.length === 1 || // c:
      (seg[0] === "c:" && seg[1] === "users" && seg.length <= 4) || // 用户根与主目录
      (seg[0] === "c:" && seg[1] === "users" && seg.length === 5 && seg[3] === "appdata"); // appdata 根与子根
    if (isAnchor) continue;

    let include = false;
    if (seg.length === 2) {
      // C:\顶层
      include = size >= Math.min(bigDirBytes, 100 * 1024 * 1024) || isSystemTopLevel(n);
    } else if (seg.length === 4 && seg[0] === "c:" && seg[1] === "users") {
      // 用户主目录子目录
      include = size >= 100 * 1024 * 1024 || isKnownUserSubdir(n);
    } else if ((seg.length === 6 || seg.length === 7) && seg[0] === "c:" && seg[1] === "users" && seg[3] === "appdata") {
      // AppData 下的应用目录
      include = size >= knownDirBytes || isKnownAppDir(n);
    } else if (size >= bigDirBytes) {
      include = true;
    }

    if (include) {
      candidates.push({ ...d, norm: n, depth: seg.length, segments: seg });
    }
  }

  // 2) 先解析分类，再按"深度优先 + 风险"去重：
  //    子目录不比祖先更安全 → 丢弃（祖先已覆盖）；子目录更安全（如 NVIDIA 根 REVIEW
  //    下的 DXCache SAFE）→ 保留子目录，并从祖先大小中扣除，避免双重计数。
  const RISK_SEVERITY = { SAFE: 0, REVIEW: 1, MOVE: 2, PROTECTED: 3 };
  const resolved = candidates.map((c) => {
    const entry = {
      path: c.path,
      name: c.segments[c.segments.length - 1],
      size: c.size,
      fileCount: c.fileCount ?? undefined,
      modifiedAt: c.modifiedAt,
      isDirectory: true,
      sizeText: formatSize(c.size),
    };
    return { ...c, entry: resolveEntry(entry) };
  });
  resolved.sort((a, b) => a.depth - b.depth || b.size - a.size);

  const picked = [];
  const pickedPrefixes = []; // 已选中条目（norm），按长度降序查找最近祖先
  for (const c of resolved) {
    if (picked.length >= maxEntries) break;
    const ancestors = pickedPrefixes.filter((p) => c.norm.startsWith(p + "/"));
    if (ancestors.length) {
      // 最近（最长）祖先
      const ancNorm = ancestors.sort((a, b) => b.length - a.length)[0];
      const anc = picked.find((p) => p.norm === ancNorm);
      const sev = RISK_SEVERITY[c.entry.risk] ?? 1;
      const ancSev = RISK_SEVERITY[anc.entry.risk] ?? 1;
      if (sev >= ancSev) continue; // 子目录不比祖先更安全 → 由祖先条目覆盖
      // 子目录更安全：保留它，并从祖先大小中扣除
      anc.entry.size = Math.max(0, anc.entry.size - c.size);
      anc.entry.sizeText = formatSize(anc.entry.size);
    }
    picked.push(c);
    pickedPrefixes.push(c.norm);
  }

  // 3) 解析分类
  const entries = picked
    .map((c) => ({ ...c.entry, depth: c.depth }))
    .filter((e) => e.size > 0);

  // 4) 大文件（单独分类，不参与目录聚合以避免视觉噪音）
  const topFiles = (scan.topFiles ?? []).map((f) => {
    const entry = {
      path: f.path,
      name: f.path.split(/[\\/]/).pop(),
      size: f.size,
      modifiedAt: f.modifiedAt,
      isDirectory: false,
      sizeText: formatSize(f.size),
    };
    return resolveEntry(entry);
  });

  // 5) 应用聚合（去重后条目按应用求和；未知归组 unknown）
  const appTotal = new Map();
  const appEntries = new Map();
  for (const e of entries) {
    const key = e.application?.key ?? "unknown";
    const total = appTotal.get(key) ?? 0;
    appTotal.set(key, total + e.size);
    if (!appEntries.has(key)) appEntries.set(key, []);
    appEntries.get(key).push(e);
  }
  const apps = [...appTotal.entries()]
    .map(([key, size]) => ({
      key,
      name: appEntries.get(key)[0]?.application?.name ?? (key === "unknown" ? "未识别" : key),
      category: appEntries.get(key)[0]?.application?.category ?? "unknown",
      size,
      sizeText: formatSize(size),
      entryCount: appEntries.get(key).length,
      entries: appEntries.get(key).sort((a, b) => b.size - a.size),
    }))
    .sort((a, b) => b.size - a.size);

  // 6) 风险分组
  const byRisk = { SAFE: [], REVIEW: [], MOVE: [], PROTECTED: [] };
  for (const e of entries) {
    if (byRisk[e.risk]) byRisk[e.risk].push(e);
  }
  for (const k of Object.keys(byRisk)) byRisk[k].sort((a, b) => b.size - a.size);

  const sum = (arr) => arr.reduce((acc, e) => acc + (e.size || 0), 0);
  const safeSum = sum(byRisk.SAFE);
  const reviewSum = sum(byRisk.REVIEW);
  const moveSum = sum(byRisk.MOVE);
  const protectedSum = sum(byRisk.PROTECTED);

  // 7) 容量区域统计（PLAN §7）：按路径前缀求子树合计
  const zone = (prefix) => {
    const norm = normalizePath(prefix);
    const node = scan.allDirs.find((d) => normalizePath(d.path) === norm);
    return node ? node.size : 0;
  };
  const zones = {
    windows: zone("C:\\Windows"),
    programFiles: zone("C:\\Program Files") + zone("C:\\Program Files (x86)"),
    programData: zone("C:\\ProgramData"),
    users: zone("C:\\Users"),
    appData: zone("C:\\Users\\" + (scan.os?.username ?? "") + "\\AppData"),
    userProfile: zone("C:\\Users\\" + (scan.os?.username ?? "")),
  };

  return {
    capacity: scan.capacity,
    apps,
    entries,
    topFiles: topFiles.slice(0, 100),
    byRisk,
    totals: { safeSum, reviewSum, moveSum, protectedSum },
    zones,
    source: scan.source,
    scannedAt: scan.scannedAt,
    elapsedMs: scan.elapsedMs,
    thresholds: scan.thresholds,
    os: scan.os,
  };
}

function isSystemTopLevel(n) {
  const seg = pathSegments(n);
  const top = seg[seg.length - 1];
  return ["windows", "program files", "program files (x86)", "programdata", "users", "recovery", "$recycle.bin", "system volume information"].includes(top);
}

function isKnownUserSubdir(n) {
  const rel = n.replace(/^c:\//, "");
  const first = rel.split("/")[0];
  const rest = rel.split("/");
  if (rest.length < 3 || rest[0] !== "users") return false;
  return ["downloads", "desktop", "documents", "pictures", "videos", "music", ".cache", ".codex", ".claude", ".cursor", ".npm", ".cargo", ".gradle", ".m2", ".ollama", ".conda", ".gitconfig"].includes(rest[2]);
}

function isKnownAppDir(n) {
  // 命中应用表即视为已知应用目录（resolveApplication 有最长优先逻辑）
  return resolveApplication(n) !== null;
}