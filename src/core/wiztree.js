// disk-doctor core — WizTree 集成：查找 / 下载 / 运行 / 流式解析 CSV
// 方案来源：WhiteMinds/disk-space-analyzer-skill (MIT) 的 find_wiztree.py / run_wiztree.py 思路。
// WizTree 为免费软件（freeware），本插件仅在其已安装或用户同意下载便携版时使用。
import { spawn, execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { createReadStream } from "node:fs";
import { normalizePath } from "./rules.js";

const WIZTREE_DIR = path.join(os.homedir(), ".wiztree");
const WIZTREE_DOWNLOAD_URL = "https://diskanalyzer.com/files/wiztree_4_21_portable.zip";

export function wiztreeHome() {
  return WIZTREE_DIR;
}

function exeCandidates() {
  return [
    path.join(WIZTREE_DIR, "WizTree64.exe"),
    path.join(WIZTREE_DIR, "WizTree.exe"),
    path.join(process.env.ProgramFiles || "C:/Program Files", "WizTree", "WizTree64.exe"),
    path.join(process.env.ProgramFiles || "C:/Program Files", "WizTree", "WizTree.exe"),
    path.join(process.env["ProgramFiles(x86)"] || "C:/Program Files (x86)", "WizTree", "WizTree.exe"),
  ];
}

export function findWizTree() {
  for (const c of exeCandidates()) {
    try {
      if (fs.existsSync(c)) return c;
    } catch { /* ignore */ }
  }
  return null;
}

export async function downloadWizTree({ onProgress } = {}) {
  const dir = WIZTREE_DIR;
  fs.mkdirSync(dir, { recursive: true });
  const zipPath = path.join(os.tmpdir(), `wiztree-${Date.now()}.zip`);
  try {
    const resp = await fetch(WIZTREE_DOWNLOAD_URL, { redirect: "follow" });
    if (!resp.ok) throw new Error(`download failed: HTTP ${resp.status}`);
    const total = Number(resp.headers.get("content-length")) || 0;
    const reader = resp.body.getReader();
    const out = fs.createWriteStream(zipPath);
    let received = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.length;
      if (!out.write(value)) await new Promise((r) => out.once("drain", r));
      if (onProgress && total) onProgress({ received, total });
    }
    await new Promise((r) => out.end(r));
    // 解压（使用 PowerShell Expand-Archive，避免引入 zip 依赖）
    await new Promise((resolve, reject) => {
      execFile(
        "powershell",
        ["-NoProfile", "-Command", `Expand-Archive -Path '${zipPath}' -DestinationPath '${dir}' -Force`],
        { windowsHide: true, timeout: 120000 },
        (err) => (err ? reject(err) : resolve()),
      );
    });
    return findWizTree();
  } finally {
    try { fs.unlinkSync(zipPath); } catch { /* ignore */ }
  }
}

export function ensureWizTree() {
  const exe = findWizTree();
  return exe ? { exe, downloaded: false } : null;
}

/**
 * 运行 WizTree 导出。返回导出的 CSV 路径。
 * @param {string} exe WizTree64.exe 路径
 * @param {string} target "C:" 或具体目录
 * @param {string} outCsv 输出 CSV
 * @param {{timeoutMs?:number, onProgress?:Function, signal?:AbortSignal}} opts
 */
export function runWizTreeExport(exe, target, outCsv, opts = {}) {
  const timeoutMs = opts.timeoutMs ?? 15 * 60 * 1000;
  const args = [target, `/export=${outCsv}`, "/admin=0"];
  return new Promise((resolve, reject) => {
    try { fs.unlinkSync(outCsv); } catch { /* ignore */ }
    const child = spawn(exe, args, { windowsHide: true });
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("WizTree 扫描超时"));
    }, timeoutMs);
    const signalAbort = () => {
      clearTimeout(timer);
      child.kill();
      reject(new Error("扫描已取消"));
    };
    opts.signal?.addEventListener("abort", signalAbort, { once: true });
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      opts.signal?.removeEventListener("abort", signalAbort);
      // 等待文件写入稳定
      const wait = () => {
        try {
          const st = fs.statSync(outCsv);
          if (st.size > 0) resolve(outCsv);
          else reject(new Error("WizTree 导出文件为空"));
        } catch {
          reject(new Error("WizTree 导出文件未生成"));
        }
      };
      setTimeout(wait, 1500);
    });
  });
}

// ── CSV 解析 ─────────────────────────────────────────────────────────────────

/**
 * 解析一行 CSV（处理引号内逗号）。返回字段数组。
 */
export function parseCsvLine(line) {
  const out = [];
  let cur = "";
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQ) {
      if (ch === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++; }
        else inQ = false;
      } else cur += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === ",") { out.push(cur); cur = ""; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

/**
 * 流式解析 WizTree CSV。列序（从满 0 起）：
 *   0 文件名称, 1 大小, 2 分配, 3 修改时间, 4 属性, 5 文件, 6 文件夹
 * 目录行的 Size = 子树内全部文件总大小；Files/Folders = 子树内文件/文件夹计数。
 * @param {string} csvPath
 * @param {{minFileSize?:number, onDir?:Function, onFile?:Function, signal?:AbortSignal}} opts
 * @returns {Promise<{dirs:Array, files:Array, capacity:object|null, stats:object}>}
 */
export async function parseWizTreeCsv(csvPath, opts = {}) {
  const minFileSize = opts.minFileSize ?? 0;
  const dirs = [];
  const files = [];
  const stats = { rows: 0, dirRows: 0, fileRows: 0, skipped: 0 };
  let capacity = null;
  const rl = readline.createInterface({ input: createReadStream(csvPath), crlfDelay: Infinity });
  for await (const line of rl) {
    if (opts.signal?.aborted) throw new Error("解析已取消");
    if (!line || line.length === 0) continue;
    // 跳过生成行与表头：表头第二列以中文"大小"或英文"Size"开头
    if (/^(生成|generated)/i.test(line)) continue;
    if (/^文件名称|^file name/i.test(line)) continue;
    const f = parseCsvLine(line);
    if (f.length < 5) { stats.skipped++; continue; }
    const rawPath = f[0] || "";
    if (!rawPath) { stats.skipped++; continue; }
    const size = parseInt(f[1] ?? "0", 10) || 0;
    const attr = parseInt(f[4] ?? "0", 10) || 0;
    const isDir = rawPath.endsWith("\\") || rawPath.endsWith("/") || (attr & 0x10) !== 0;
    stats.rows++;
    if (isDir) {
      stats.dirRows++;
      const filesCol = parseInt(f[5] ?? "0", 10) || 0;
      const foldersCol = parseInt(f[6] ?? "0", 10) || 0;
      const entry = {
        path: rawPath.replace(/[\\/]+$/, ""),
        size,
        fileCount: filesCol,
        folderCount: foldersCol,
        modifiedAt: f[3] || undefined,
      };
      if (rawPath.replace(/[\\/]+$/, "").toLowerCase() === "c:" || /^[a-z]:$/.test(rawPath.replace(/[\\/]+$/, "").toLowerCase())) {
        capacity = {
          total: parseInt(f[7] ?? "0", 10) || 0,
          free: parseInt(f[8] ?? "0", 10) || 0,
          used: parseInt(f[9] ?? "0", 10) || 0,
        };
      }
      if (opts.onDir) opts.onDir(entry);
      else dirs.push(entry);
    } else {
      stats.fileRows++;
      if (size >= minFileSize) {
        const entry = {
          path: rawPath,
          size,
          modifiedAt: f[3] || undefined,
          parentDir: dirOf(rawPath),
        };
        if (opts.onFile) opts.onFile(entry);
        else files.push(entry);
      }
    }
  }
  return { dirs, files, capacity, stats };
}

export function dirOf(filePath) {
  const norm = normalizePath(filePath);
  const idx = norm.lastIndexOf("/");
  return idx > 0 ? norm.slice(0, idx) : norm;
}