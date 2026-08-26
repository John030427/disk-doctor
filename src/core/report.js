// disk-doctor core — 报告渲染：Markdown（聊天用）+ JSON 载荷（工具卡片用）
import { formatSize } from "./format.js";
import { RISK_ICON, RISK_LABEL, RECOMMENDATION_LABEL } from "./types.js";
import { renderDiffMarkdown } from "./diff.js";

/**
 * 生成完整 Markdown 报告（PLAN §24 的最终呈现格式）。
 * @param {object} a analyzeScan 的返回值
 * @param {object|null} diff diffSnapshots 的返回值（可选，存在则嵌入"较上次"节）
 */
export function renderMarkdown(a, diff = null) {
  const L = [];
  const cap = a.capacity;
  L.push("# C 盘体检报告");
  L.push("");
  L.push(`总容量：**${formatSize(cap.total)}**`);
  L.push(`已使用：**${formatSize(cap.used)}**`);
  L.push(`剩余：**${formatSize(cap.free)}**` + (cap.total > 0 && cap.free / cap.total < 0.15 ? " ⚠️（空间紧张，建议处理）" : ""));
  L.push(`扫描耗时：${Math.round((a.elapsedMs ?? 0) / 1000)} 秒（来源：${a.source?.kind === "wiztree" ? "WizTree NTFS 直读" : "内置遍历"}）`);
  L.push("");

  // 较上次扫描的变化（用户核心诉求：这周比上周多了什么）
  if (diff) {
    L.push(renderDiffMarkdown(diff));
    L.push("");
  }

  // 空间占用分区（PLAN §7）
  const zones = [
    ["Windows 系统", a.zones.windows],
    ["Program Files", a.zones.programFiles],
    ["ProgramData", a.zones.programData],
    ["用户目录", a.zones.userProfile],
    ["其中 AppData", a.zones.appData],
  ].filter(([, s]) => s > 0).sort((x, y) => y[1] - x[1]);
  if (zones.length) {
    L.push("## 空间分布");
    L.push("");
    for (const [name, s] of zones) L.push(`- ${name}：${formatSize(s)}`);
    L.push("");
  }

  // 应用聚合
  L.push("## 主要占用（按软件）");
  L.push("");
  for (const app of a.apps.slice(0, 15)) {
    L.push(`**${APP_ICON[app.category] ?? "📦"} ${app.name}** — ${app.sizeText}`);
    for (const e of app.entries.slice(0, 6)) {
      const icon = RISK_ICON[e.risk] ?? "🟡";
      L.push(`- ${icon} ${e.component}：${e.sizeText}`);
    }
    if (app.entries.length > 6) L.push(`- … 还有 ${app.entries.length - 6} 项`);
    L.push("");
  }
  if (a.apps.length > 15) L.push(`… 共 ${a.apps.length} 个应用/分组\n`);

  // 风险分组
  const section = (title, list, hint) => {
    if (!list.length) return;
    L.push(`## ${title}`);
    L.push("");
    if (hint) { L.push(`> ${hint}`); L.push(""); }
    for (const e of list.slice(0, 12)) {
      const icon = RISK_ICON[e.risk] ?? "🟡";
      const appName = e.application?.name ?? "未识别";
      L.push(`### ${icon} ${appName} — ${e.component}`);
      L.push("");
      L.push(`- 大小：${e.sizeText}`);
      L.push(`- 类型：${e.dataType ?? "unknown"}`);
      L.push(`- 路径：\`${e.path}\``);
      L.push(`- 作用：${e.description ?? "无法确定"}`);
      L.push(`- 原因：${e.reason ?? "无法确定"}`);
      if (e.deletionImpact) L.push(`- 删除影响：${e.deletionImpact}`);
      if (e.migration) L.push(`- 迁移建议：${e.migration}`);
      L.push("");
    }
    if (list.length > 12) L.push(`… 共 ${list.length} 项\n`);
    L.push(`小计：**${formatSize(list.reduce((s, e) => s + e.size, 0))}**`);
    L.push("");
  };

  section("🟢 可以安全清理", a.byRisk.SAFE, "删除后会自动重新生成，不包含用户数据。以下仅建议，本插件不会自动删除任何文件。");
  section("🟡 需要确认", a.byRisk.REVIEW, "存在不确定性，删除前请逐个确认。");
  section("🔵 建议迁移", a.byRisk.MOVE, "内容有价值，但更适合迁移到其他磁盘。");

  // 大文件
  if (a.topFiles.length) {
    L.push("## 大文件（Top）");
    L.push("");
    for (const f of a.topFiles.slice(0, 20)) {
      const icon = RISK_ICON[f.risk] ?? "🟡";
      const appName = f.application?.name ?? "未识别";
      L.push(`- ${icon} ${f.sizeText}　${f.name}（${appName}）\`${f.path}\``);
    }
    L.push("");
  }

  // 汇总
  L.push("## 汇总");
  L.push("");
  L.push(`- 🟢 可安全清理：**${formatSize(a.totals.safeSum)}**`);
  L.push(`- 🟡 需确认：**${formatSize(a.totals.reviewSum)}**`);
  L.push(`- 🔵 建议迁移：**${formatSize(a.totals.moveSum)}**`);
  L.push(`- 🔴 系统保护（不建议删除）：**${formatSize(a.totals.protectedSum)}**`);
  L.push("");
  L.push("> 本工具第一版只做「体检」，不会删除任何文件。需要释放空间时，请在确认后使用系统自带清理工具或手动操作。");
  return L.join("\n");
}

const APP_ICON = {
  "ai-agent": "🤖", browser: "🌐", developer: "🛠️", application: "📦",
  windows: "🖥️", system: "🔧", user: "📁", unknown: "📄",
};

/**
 * 生成工具卡片 JSON 载荷（有界大小，避免超限）。
 */
export function buildPayload(a) {
  return {
    v: 1,
    capacity: {
      total: a.capacity.total,
      used: a.capacity.used,
      free: a.capacity.free,
      totalText: formatSize(a.capacity.total),
      usedText: formatSize(a.capacity.used),
      freeText: formatSize(a.capacity.free),
      critical: a.capacity.total > 0 && a.capacity.free / a.capacity.total < 0.15,
    },
    scannedAt: a.scannedAt,
    elapsedMs: a.elapsedMs,
    source: a.source?.kind,
    diff: a.diffPayload ?? null,
    totals: {
      safe: a.totals.safeSum,
      safeText: formatSize(a.totals.safeSum),
      review: a.totals.reviewSum,
      reviewText: formatSize(a.totals.reviewSum),
      move: a.totals.moveSum,
      moveText: formatSize(a.totals.moveSum),
      protected: a.totals.protectedSum,
      protectedText: formatSize(a.totals.protectedSum),
    },
    zones: a.zones,
    apps: a.apps.slice(0, 20).map((app) => ({
      name: app.name,
      category: app.category,
      size: app.size,
      sizeText: app.sizeText,
    })),
    entries: a.entries.slice(0, 100).map((e) => ({
      app: e.application?.name ?? null,
      appKey: e.application?.key ?? null,
      component: e.component,
      type: e.dataType,
      risk: e.risk,
      rec: RECOMMENDATION_LABEL[e.recommendation] ?? "review",
      size: e.size,
      sizeText: e.sizeText,
      path: e.path,
      desc: e.description,
      reason: e.reason,
      impact: e.deletionImpact,
      migration: e.migration,
    })),
    topFiles: a.topFiles.slice(0, 50).map((f) => ({
      name: f.name,
      app: f.application?.name ?? null,
      risk: f.risk,
      size: f.size,
      sizeText: f.sizeText,
      path: f.path,
    })),
  };
}

/** 单条目五问文本（PLAN §18） */
export function entryCard(e) {
  const icon = RISK_ICON[e.risk] ?? "🟡";
  return [
    `${e.application?.name ?? "未识别"}`,
    "",
    `组件：${e.component ?? "未知"}`,
    `类型：${e.dataType ?? "unknown"}`,
    `路径：${e.path}`,
    `大小：${e.sizeText ?? formatSize(e.size)}`,
    `状态：${icon} ${RISK_LABEL[e.risk] ?? "需要确认"}`,
    "",
    `作用：${e.description ?? "无法确定"}`,
    `原因：${e.reason ?? "无法确定"}`,
    e.deletionImpact ? `删除影响：${e.deletionImpact}` : null,
    e.migration ? `迁移建议：${e.migration}` : null,
  ].filter(Boolean).join("\n");
}