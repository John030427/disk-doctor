// disk-doctor core — 扫描编排：容量 + 目录/文件聚合 → 供分析管道使用
import fs from "node:fs";
import os from "node:os";
import { getVolumeCapacity } from "./capacity.js";
import { findWizTree, downloadWizTree, runWizTreeExport, parseWizTreeCsv } from "./wiztree.js";
import { walk } from "./walker.js";
import { normalizePath } from "./rules.js";

export const DEFAULT_OPTS = Object.freeze({
  root: "C:\\",
  bigDirBytes: 500 * 1024 * 1024,   // 任意深度的大目录阈值（500MB）
  knownDirBytes: 50 * 1024 * 1024,  // 已知应用目录阈值（50MB）
  minFileBytes: 200 * 1024 * 1024,  // 大文件阈值（200MB）
  maxTopDirs: 100,                  // Top N 大目录
  maxTopFiles: 200,                 // Top N 大文件
  allowDownloadWizTree: true,
  useWizTree: true,                 // false 则用内置遍历
});

/**
 * 执行扫描。
 * @param {{root?:string, useWizTree?:boolean, allowDownloadWizTree?:boolean,
 *          bigDirBytes?:number, knownDirBytes?:number, minFileBytes?:number,
 *          maxTopDirs?:number, maxTopFiles?:number, signal?:AbortSignal, onProgress?:Function}} opts
 */
export async function scanDrive(opts = {}) {
  const o = { ...DEFAULT_OPTS, ...opts };
  const root = o.root || "C:\\";
  const signal = o.signal;
  const started = Date.now();
  const capacity = await getVolumeCapacity(root);

  let dirs = [];
  let files = [];
  let capacityFallback = null;
  const source = { kind: "none" };

  if (o.useWizTree) {
    let exe = findWizTree();
    if (!exe && o.allowDownloadWizTree) {
      if (o.onProgress) o.onProgress({ stage: "download-wiztree", message: "正在下载 WizTree 便携版（首次使用）…" });
      exe = await downloadWizTree();
    }
    if (exe) {
      if (o.onProgress) o.onProgress({ stage: "scan", message: `WizTree 正在扫描 ${root}（NTFS MFT 直读，通常 1 分钟内）…` });
      const outCsv = pathJoinTemp(`disk-doctor-${Date.now()}.csv`);
      try {
        await runWizTreeExport(exe, root, outCsv, { signal, timeoutMs: 20 * 60 * 1000 });
        if (o.onProgress) o.onProgress({ stage: "parse", message: "正在解析扫描结果…" });
        const parsed = await parseWizTreeCsv(outCsv, {
          minFileSize: o.minFileBytes,
          signal,
          onDir: (d) => dirs.push(d),
        });
        files = parsed.files;
        capacityFallback = parsed.capacity;
        source.kind = "wiztree";
        source.csv = outCsv;
        source.stats = parsed.stats;
      } catch (e) {
        // WizTree 失败时回退内置遍历
        source.wiztreeError = String(e.message || e);
        dirs = [];
        files = [];
      } finally {
        try { fs.unlinkSync(outCsv); } catch { /* ignore */ }
      }
    }
  }

  if (dirs.length === 0) {
    if (o.onProgress) o.onProgress({ stage: "scan", message: "使用内置并行遍历扫描中（可能较慢）…" });
    const res = await walk(root, {
      concurrency: 32,
      minFileSize: o.minFileBytes,
      signal,
      onProgress: (p) => o.onProgress?.({ stage: "scan", message: `已统计 ${p.totalFiles} 个文件…` }),
    });
    dirs = res.dirs;
    files = res.files;
    source.kind = "walker";
    source.errors = res.errors;
  }

  // 容量：优先 WizTree 根行，其次 statfs
  const cap = {
    total: capacity?.total || capacityFallback?.total || 0,
    free: capacity?.free || capacityFallback?.free || 0,
    used: capacity?.used || capacityFallback?.used || 0,
  };

  // 排序
  dirs.sort((a, b) => b.size - a.size);
  files.sort((a, b) => b.size - a.size);

  const topDirs = dirs.slice(0, o.maxTopDirs);
  const topFiles = files.slice(0, o.maxTopFiles).map((f) => ({
    path: f.path, size: f.size, modifiedAt: f.modifiedAt,
  }));

  return {
    source,
    capacity: cap,
    topDirs,
    topFiles,
    allDirs: dirs,          // 供分析层二次筛选
    allFiles: files,
    thresholds: {
      bigDirBytes: o.bigDirBytes,
      knownDirBytes: o.knownDirBytes,
      minFileBytes: o.minFileBytes,
    },
    elapsedMs: Date.now() - started,
    scannedAt: new Date().toISOString(),
    os: {
      homedir: os.homedir(),
      username: process.env.USERNAME || os.userInfo().username,
    },
  };
}

function pathJoinTemp(name) {
  return requirePathJoin(process.env.TEMP || os.tmpdir(), name);
}

// Node ESM 没有 __dirname 问题的场景直接用 path 模块
import path from "node:path";
function requirePathJoin(...parts) {
  return path.join(...parts);
}

// 便捷：规范化顶层目录辨认
export function topLevelDirs(dirs) {
  const seen = new Map();
  for (const d of dirs) {
    const n = normalizePath(d.path);
    const seg = n.split("/").filter(Boolean);
    if (seg.length < 2) continue;
    const top = seg[0] === "" ? seg[1] : seg[0];
    if (!seen.has(top)) seen.set(top, d);
  }
  return [...seen.values()];
}