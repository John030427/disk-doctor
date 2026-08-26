// disk-doctor — DSH Host 插件
//  1) 注册 `disk_doctor` 动态工具（扫描 + 分析 + 报告，供模型调用）
//  2) 注册 /api/disk-doctor 路由（供浏览器 UI 面板查询状态 / 触发扫描）
import { defineTool } from "@deepseek-ai/dsh-tools";
import {
  scanDrive, analyzeScan, renderMarkdown, buildPayload,
  loadSnapshots, saveSnapshot, summarize,
  diffSnapshots, diffPayload,
} from "../core/index.js";

export const name = "disk-doctor";
export const inject = ["tools", "webServer"];

// ── 扫描状态（进程内单例）──────────────────────────────────────────────────
const state = {
  running: false,
  progressMsg: null,
  startedAt: null,
  finishedAt: null,
  lastScan: null, // buildPayload 结果
  lastError: null,
};

/** 完整扫描 + 分析 + 快照对比（工具与 HTTP 共用）。 */
async function runFullScan({ root, minFileBytes, maxEntries, signal, onProgress }) {
  const scan = await scanDrive({
    root: root || "C:\\",
    minFileBytes: minFileBytes ?? 200 * 1024 * 1024,
    signal,
    onProgress,
  });
  const analysis = analyzeScan(scan, { minFileBytes: minFileBytes ?? 200 * 1024 * 1024, maxEntries: maxEntries ?? 140 });

  // 快照：与上次对比（新增/增长/清理），并落盘供下次对比
  const history = loadSnapshots();
  const prev = history.length ? history[history.length - 1] : null;
  const cur = summarize(analysis);
  const diff = diffSnapshots(prev, cur);
  saveSnapshot(cur);
  analysis.diffPayload = diffPayload(diff);

  const markdown = renderMarkdown(analysis, diff);
  return { scan, analysis, diff, markdown };
}

async function runScanAsync({ root, minFileBytes, maxEntries }) {
  if (state.running) return { running: true };
  state.running = true;
  state.progressMsg = "正在启动…";
  state.startedAt = Date.now();
  state.lastError = null;
  try {
    const { scan, analysis } = await runFullScan({
      root, minFileBytes, maxEntries,
      onProgress: (p) => { state.progressMsg = p.message ?? p.stage; },
    });
    state.lastScan = buildPayload(analysis);
    state.finishedAt = Date.now();
    return { running: false, ok: true };
  } catch (e) {
    state.lastError = String(e?.message ?? e);
    return { running: false, ok: false, error: state.lastError };
  } finally {
    state.running = false;
    state.progressMsg = null;
  }
}

function statusPayload() {
  return {
    running: state.running,
    progressMsg: state.progressMsg,
    startedAt: state.startedAt,
    finishedAt: state.finishedAt,
    lastError: state.lastError,
    lastScan: state.lastScan,
  };
}

function json(res, statusCode, data) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

async function readBody(req) {
  return new Promise((resolve) => {
    let data = "";
    req.on("data", (chunk) => { data += chunk; if (data.length > 1e6) req.destroy(); });
    req.on("end", () => resolve(data));
    req.on("error", () => resolve(""));
  });
}

export function apply(ctx) {
  // ── 1) 动态工具 ────────────────────────────────────────────────────────────
  ctx.tools.register(defineTool({
    name: "disk_doctor",
    description:
      "扫描并分析 Windows 磁盘空间（默认 C 盘）：统计容量、找出大目录/大文件，" +
      "识别每个占用属于哪个软件、什么组件、能否安全删除（四级风险：🟢SAFE/🟡REVIEW/🔵MOVE/🔴PROTECTED）。" +
      "本工具只做只读分析与建议，绝不删除任何文件。首次使用会自动下载 WizTree 便携版以加速扫描（约 2MB，存于 ~/.wiztree）。",
    parameters: {
      root: {
        type: "string",
        description: "要扫描的盘符或目录（默认 C:\\）。例如 'C:' 或 'C:\\Users\\xxx'。",
      },
      minFileMB: {
        type: "integer",
        description: "纳入大文件列表的最小文件大小（MB，默认 200）。",
      },
      maxEntries: {
        type: "integer",
        description: "最多返回的条目数（默认 140）。",
      },
    },
    output: {
      schema: {
        type: "object",
        additionalProperties: false,
        properties: {
          capacity: {
            type: "object",
            additionalProperties: false,
            required: true,
            properties: {
              totalText: { type: "string", required: true },
              usedText: { type: "string", required: true },
              freeText: { type: "string", required: true },
              critical: { type: "boolean", required: true },
            },
          },
          totals: {
            type: "object",
            additionalProperties: false,
            required: true,
            properties: {
              safeText: { type: "string", required: true },
              reviewText: { type: "string", required: true },
              moveText: { type: "string", required: true },
              protectedText: { type: "string", required: true },
            },
          },
          diff: {
            type: "object",
            additionalProperties: false,
            required: true,
            properties: {
              hasBaseline: { type: "boolean", required: true },
              prevScannedAt: { type: "string" },
              totalNewText: { type: "string", required: true },
              totalGrownText: { type: "string", required: true },
              totalShrunkText: { type: "string", required: true },
              newTopFiles: {
                type: "array",
                required: true,
                items: {
                  type: "object",
                  additionalProperties: false,
                  properties: {
                    name: { type: "string", required: true },
                    sizeText: { type: "string", required: true },
                    app: { type: "string" },
                    path: { type: "string", required: true },
                  },
                },
              },
            },
          },
          apps: {
            type: "array",
            required: true,
            items: {
              type: "object",
              additionalProperties: false,
              properties: {
                name: { type: "string", required: true },
                sizeText: { type: "string", required: true },
                category: { type: "string", required: true },
              },
            },
          },
          entries: {
            type: "array",
            required: true,
            items: {
              type: "object",
              additionalProperties: false,
              properties: {
                app: { type: "string" },
                component: { type: "string", required: true },
                risk: { type: "string", required: true },
                rec: { type: "string", required: true },
                sizeText: { type: "string", required: true },
                path: { type: "string", required: true },
                desc: { type: "string", required: true },
                reason: { type: "string", required: true },
                impact: { type: "string" },
              },
            },
          },
          markdown: { type: "string", required: true },
          scannedAt: { type: "string", required: true },
        },
      },
      render: (_args, value) => [{
        type: "text",
        text: value.markdown,
      }],
    },
    async execute(args, exec) {
      const { scan, analysis, diff, markdown } = await runFullScan({
        root: args.root,
        minFileBytes: (args.minFileMB || 200) * 1024 * 1024,
        maxEntries: args.maxEntries,
        signal: exec?.signal,
      });
      return {
        capacity: {
          totalText: fmt(scan.capacity.total),
          usedText: fmt(scan.capacity.used),
          freeText: fmt(scan.capacity.free),
          critical: scan.capacity.total > 0 && scan.capacity.free / scan.capacity.total < 0.15,
        },
        totals: {
          safeText: fmt(analysis.totals.safeSum),
          reviewText: fmt(analysis.totals.reviewSum),
          moveText: fmt(analysis.totals.moveSum),
          protectedText: fmt(analysis.totals.protectedSum),
        },
        diff: {
          hasBaseline: diff.hasBaseline,
          prevScannedAt: diff.prevScannedAt,
          totalNewText: fmt(diff.totalNewBytes),
          totalGrownText: fmt(diff.totalGrownBytes),
          totalShrunkText: fmt(diff.totalShrunkBytes),
          newTopFiles: diff.newTopFiles.slice(0, 15).map((f) => ({
            name: f.name, sizeText: fmt(f.size), app: f.app, path: f.path,
          })),
        },
        apps: analysis.apps.slice(0, 20).map((a) => ({
          name: a.name, sizeText: a.sizeText, category: a.category,
        })),
        entries: analysis.entries.slice(0, 100).map((e) => ({
          app: e.application?.name ?? null,
          component: e.component,
          risk: e.risk,
          rec: e.recommendation,
          sizeText: e.sizeText,
          path: e.path,
          desc: e.description,
          reason: e.reason,
          impact: e.deletionImpact,
        })),
        markdown,
        scannedAt: scan.scannedAt,
      };
    },
    presentCall: (args) => ({
      card: "generic",
      title: "C 盘扫描与空间分析",
      kind: "other",
      rawInput: args,
    }),
  }));

  // ── 2) HTTP 路由：浏览器面板用 ────────────────────────────────────────────
  const webServer = ctx.get("webServer");
  if (webServer) {
    webServer.register({
      kind: "prefix",
      path: "/api/disk-doctor",
      handler: async (req, res) => {
        try {
          const url = new URL(req.url ?? "/", "http://x");
          const p = url.pathname.replace(/\/+$/, "");
          if (req.method === "GET" && p.endsWith("/status")) {
            json(res, 200, statusPayload());
            return;
          }
          if (req.method === "POST" && p.endsWith("/scan")) {
            let body = {};
            try { body = JSON.parse(await readBody(req) || "{}"); } catch { /* ignore */ }
            // 立即返回（fire-and-forget），面板通过轮询 /status 获取进度与结果
            if (!state.running) {
              runScanAsync({
                root: body.root,
                minFileBytes: typeof body.minFileMB === "number" ? body.minFileMB * 1024 * 1024 : undefined,
                maxEntries: typeof body.maxEntries === "number" ? body.maxEntries : undefined,
              });
            }
            json(res, 200, statusPayload());
            return;
          }
          json(res, 404, { error: "not found" });
        } catch (e) {
          json(res, 500, { error: String(e?.message ?? e) });
        }
      },
    });
  }
}

function fmt(bytes) {
  const u = ["B", "KB", "MB", "GB", "TB"];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(i === 0 ? 0 : 1)} ${u[i]}`;
}