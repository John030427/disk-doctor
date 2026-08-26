// disk-doctor core — 内置并行目录遍历（WizTree 不可用时的兜底扫描器）
// 架构借鉴 qarmin/czkawka (MIT) 的 DirTraversalBuilder：并行 + 进度 + 可取消。
import fs from "node:fs";
import path from "node:path";

// 不进入的目录名（避免循环引用/系统盘遍历爆炸）
const HARD_SKIP = new Set([
  "$recycle.bin", "system volume information", "windows.old",
]);

async function readDirEntries(dir) {
  const dirents = await fs.promises.readdir(dir, { withFileTypes: true });
  return dirents;
}

/**
 * 并行遍历 root。
 * @param {string} root
 * @param {{concurrency?:number, minFileSize?:number, skipNames?:string[], signal?:AbortSignal, onProgress?:Function}} opts
 * @returns {Promise<{dirs:Array<{path:string,size:number,fileCount:number,directFileCount:number}>,
 *                    files:Array<{path:string,size:number,parentDir:string}>,
 *                    errors:Array<{path:string,message:string}>}>}
 */
export async function walk(root, opts = {}) {
  const concurrency = Math.max(1, Math.min(64, opts.concurrency ?? 24));
  const minFileSize = opts.minFileSize ?? 0;
  const skipNames = new Set((opts.skipNames ?? []).map((s) => s.toLowerCase()));
  const signal = opts.signal;

  const dirs = [];              // 每个目录的直接文件大小 + 计数
  const files = [];
  const errors = [];
  const dirMeta = new Map();    // normPath -> { direct, fileCount }

  let totalFiles = 0;
  const queue = [root];
  let active = 0;
  let done = false;

  const aggregate = (normPath, direct, fileCount) => {
    dirMeta.set(normPath, { direct, fileCount });
    // 自底向上累积父路径（直接文件大小累加 = 子树大小）
    let parent = normPath.lastIndexOf("/");
    while (parent > 0) {
      const p = normPath.slice(0, parent);
      const m = dirMeta.get(p);
      if (m) { m.direct += direct; m.fileCount += fileCount; break; }
      parent = p.lastIndexOf("/");
    }
  };

  const workDir = async (dir) => {
    const norm = dir.toLowerCase();
    let entries;
    try {
      entries = await readDirEntries(dir);
    } catch (e) {
      errors.push({ path: dir, message: e.code || String(e.message || e) });
      return;
    }
    let direct = 0;
    let fileCount = 0;
    const subdirs = [];
    for (const ent of entries) {
      if (signal?.aborted) throw new Error("扫描已取消");
      const full = path.join(dir, ent.name);
      try {
        if (ent.isDirectory()) {
          if (skipNames.has(ent.name.toLowerCase()) || HARD_SKIP.has(ent.name.toLowerCase())) continue;
          if (ent.isSymbolicLink()) continue; // 跳过符号链接/挂载点，避免循环
          subdirs.push(full);
        } else if (ent.isFile()) {
          totalFiles++;
          const st = await fs.promises.stat(full).catch(() => null);
          if (!st) continue;
          direct += st.size;
          fileCount++;
          if (st.size >= minFileSize) {
            files.push({ path: full, size: st.size, parentDir: norm.slice(0, norm.lastIndexOf("/")) });
          }
        } else if (ent.isSymbolicLink()) {
          // 符号链接文件：计入大小但跳过跟随
          const st = await fs.promises.lstat(full).catch(() => null);
          if (st) { direct += st.size; fileCount++; }
        }
      } catch { /* 单文件失败忽略 */ }
    }
    aggregate(norm, direct, fileCount);
    dirs.push({ path: norm, size: direct, directFileCount: fileCount });
    for (const sub of subdirs) queue.push(sub);
  };

  const pump = async () => {
    while (queue.length > 0 && !done) {
      const dir = queue.shift();
      active++;
      try {
        await workDir(dir);
      } catch (e) {
        if (signal?.aborted) { done = true; throw e; }
        errors.push({ path: dir, message: String(e.message || e) });
      } finally {
        active--;
        if (opts.onProgress && totalFiles % 5000 === 0) opts.onProgress({ totalFiles });
      }
    }
  };

  const workers = [];
  for (let i = 0; i < concurrency; i++) workers.push(pump());
  await Promise.all(workers);

  // 计算子树总大小（直接大小加上所有后代 —— 通过自底向上已完成；这里修正 dirs 的 size）
  const outDirs = dirs.map((d) => {
    const meta = dirMeta.get(d.path);
    return {
      path: d.path,
      size: meta ? meta.direct : d.size,
      fileCount: meta ? meta.fileCount : d.directFileCount,
      directFileCount: d.directFileCount,
    };
  });

  return { dirs: outDirs, files, errors };
}