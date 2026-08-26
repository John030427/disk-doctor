// disk-doctor — DSH 浏览器端（Client）插件
//  1) 侧边栏底部按钮「磁盘医生」+ 可展开面板（容量 / 一键扫描 / 风险汇总 / Top 应用）
//  2) `disk_doctor` 工具调用卡片（扫描报告摘要）
// 纯 React.createElement 实现（无 JSX/TS/import）；所有网络与解析均带 try/catch，
// 任何异常回退纯文本展示，绝不阻塞对话。
window.__ModuleLoader__.load({
  id: "disk-doctor",
  factory: (require) => {
    var React = require("react");
    var h = React.createElement;
    var useState = React.useState;
    var useEffect = React.useEffect;

    // ── 样式（内联；CSS 变量兼容亮暗主题） ──────────────────────────────────
    var S = {
      btn: {
        boxSizing: "border-box",
        width: "100%",
        height: 49,
        display: "flex",
        alignItems: "center",
        justifyContent: "flex-start",
        gap: 8,
        padding: "0 12px",
        border: "none",
        background: "none",
        color: "var(--dsw-alias-label-secondary, inherit)",
        cursor: "pointer",
        fontSize: 13,
        fontWeight: 500,
        borderRadius: 8,
      },
      panel: {
        boxSizing: "border-box",
        width: "100%",
        maxHeight: "min(60vh, 560px)",
        overflowY: "auto",
        borderRadius: 10,
        border: "1px solid var(--dsw-alias-border-l2, rgba(128,128,128,.25))",
        background: "var(--dsw-alias-surface-card, rgba(0,0,0,0.03))",
        padding: "10px 12px",
        fontSize: 12.5,
        lineHeight: 1.55,
        color: "var(--dsw-alias-label-primary, inherit)",
        marginTop: 6,
      },
      title: { fontWeight: 700, fontSize: 13.5, display: "flex", justifyContent: "space-between", alignItems: "center" },
      row: { display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", margin: "6px 0" },
      chip: {
        borderRadius: 8,
        padding: "2px 8px",
        background: "var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,.12))",
        fontWeight: 600,
        fontSize: 12,
      },
      appRow: { display: "flex", justifyContent: "space-between", gap: 8, padding: "1px 0", minWidth: 0 },
      appName: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 },
      mono: { fontFamily: "monospace", fontSize: 11.5 },
      muted: { opacity: 0.65 },
      scanBtn: {
        border: "none",
        borderRadius: 8,
        padding: "6px 14px",
        fontWeight: 600,
        fontSize: 12.5,
        cursor: "pointer",
        color: "#fff",
        background: "var(--dsw-alias-state-business-primary, #0b6bcb)",
      },
      scanBtnDisabled: { opacity: 0.55, cursor: "default" },
      closeBtn: { background: "none", border: "none", cursor: "pointer", color: "var(--dsw-alias-label-secondary, inherit)", fontSize: 15, padding: "0 2px" },
      list: { margin: "2px 0", paddingLeft: 0, listStyle: "none" },
      li: { padding: "1px 0" },
      pre: { whiteSpace: "pre-wrap", wordBreak: "break-word", fontSize: 11.5, margin: 0, color: "var(--dsw-alias-label-secondary, inherit)" },
    };

    var RISK_COLOR = { SAFE: "#2e9e5b", REVIEW: "#d99a2b", MOVE: "#0b6bcb", PROTECTED: "#e5484d" };
    var RISK_LABEL = { SAFE: "可删", REVIEW: "需确认", MOVE: "可迁移", PROTECTED: "系统" };

    // ── 数据访问 ─────────────────────────────────────────────────────────────
    async function api(path, opts) {
      var r = await fetch(path, opts);
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }

    // ── 面板组件 ─────────────────────────────────────────────────────────────
    function DiskDoctorPanel(props) {
      var wide = props.wide !== false;
      var openState = useState(false);
      var open = openState[0];
      var setOpen = openState[1];
      var stState = useState(null);
      var st = stState[0];
      var setSt = stState[1];
      var busyState = useState(false);
      var busy = busyState[0];
      var setBusy = busyState[1];
      var errState = useState(null);
      var err = errState[0];
      var setErr = errState[1];

      function refresh() {
        return api("/api/disk-doctor/status")
          .then(function (s) { setSt(s); })
          .catch(function (e) { setErr(String(e && e.message || e)); });
      }

      useEffect(function () {
        if (!open) return;
        refresh();
        var t = setInterval(refresh, 2500);
        return function () { clearInterval(t); };
      }, [open]);

      function startScan() {
        setBusy(true);
        setErr(null);
        api("/api/disk-doctor/scan", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })
          .then(function (s) { setSt(s); })
          .catch(function (e) { setErr(String(e && e.message || e)); })
          .finally(function () { setBusy(false); });
      }

      var running = !!(st && st.running);
      var ls = st && st.lastScan;
      var cap = ls && ls.capacity;

      var children = [];
      children.push(h("button", {
        type: "button",
        key: "btn",
        style: S.btn,
        onClick: function () { setOpen(!open); },
        title: "C 盘扫描与空间分析",
        "data-disk-doctor-toggle": open ? "open" : "closed",
      }, h("span", { style: { fontSize: 15 } }, "🧭"), wide ? h("span", null, "磁盘医生") : null));

      if (!open) return h("div", null, children);

      var inner = [];
      inner.push(h("div", { key: "title", style: S.title },
        h("span", null, "🧭 磁盘医生 · C 盘体检"),
        h("button", { type: "button", style: S.closeBtn, onClick: function () { setOpen(false); } }, "✕")));

      if (err) inner.push(h("div", { key: "err", style: { color: "#e5484d", marginTop: 6 } }, "⚠️ " + err));

      if (cap) {
        inner.push(h("div", { key: "cap", style: S.row },
          h("span", { style: S.chip }, "总 " + cap.totalText),
          h("span", { style: S.chip }, "已用 " + cap.usedText),
          h("span", { style: Object.assign({}, S.chip, cap.critical ? { color: "#e5484d" } : {}) }, "剩余 " + cap.freeText + (cap.critical ? " ⚠️" : ""))));
      }

      inner.push(h("div", { key: "actions", style: S.row },
        h("button", {
          type: "button",
          style: Object.assign({}, S.scanBtn, (running || busy) ? S.scanBtnDisabled : {}),
          disabled: running || busy,
          onClick: startScan,
        }, running ? "扫描中…" : "开始扫描"),
        running && st.progressMsg ? h("span", { style: S.muted }, st.progressMsg) : null,
        st && st.finishedAt && !running ? h("span", { style: S.muted }, "上次：" + new Date(st.finishedAt).toLocaleTimeString()) : null));

      if (running) inner.push(h("div", { key: "running", style: Object.assign({}, S.muted, { marginTop: 4 }) }, "扫描约需 10~60 秒（WizTree NTFS 直读），完成后自动刷新。"));

      if (ls && ls.totals) {
        inner.push(h("div", { key: "totals", style: S.row },
          h("span", { style: Object.assign({}, S.chip, { color: RISK_COLOR.SAFE }) }, "🟢 " + ls.totals.safeText),
          h("span", { style: Object.assign({}, S.chip, { color: RISK_COLOR.REVIEW }) }, "🟡 " + ls.totals.reviewText),
          h("span", { style: Object.assign({}, S.chip, { color: RISK_COLOR.MOVE }) }, "🔵 " + ls.totals.moveText),
          h("span", { style: Object.assign({}, S.chip, { color: RISK_COLOR.PROTECTED }) }, "🔴 " + ls.totals.protectedText)));
      }

      // 较上次的变化（用户核心诉求）
      if (ls && ls.diff) {
        var d = ls.diff;
        inner.push(h("div", { key: "diff", style: Object.assign({}, S.row, { borderTop: "1px solid var(--dsw-alias-border-l2, rgba(128,128,128,.2))", paddingTop: 6 }) },
          h("span", { style: { fontWeight: 600 } }, "📈 较上次"),
          d.totalNewText && d.totalNewText !== "0 B" ? h("span", { style: Object.assign({}, S.chip, { color: "#e5484d" }) }, "新增 " + d.totalNewText) : null,
          d.totalShrunkText && d.totalShrunkText !== "0 B" ? h("span", { style: Object.assign({}, S.chip, { color: "#2e9e5b" }) }, "清理 " + d.totalShrunkText) : null,
          d.hasBaseline ? null : h("span", { style: S.muted }, "（基线）")));
        if (d.newTopFiles && d.newTopFiles.length) {
          inner.push(h("div", { key: "newfiles", style: { fontWeight: 600, marginTop: 4 } }, "🆕 本次新增的大文件"));
          inner.push(h("ul", { key: "nfl", style: S.list },
            d.newTopFiles.slice(0, 5).map(function (f) {
              return h("li", { key: f.path, style: S.li },
                h("span", { style: Object.assign({}, S.mono, { color: "#e5484d" }) }, f.sizeText + "  "),
                h("span", null, f.name + (f.app ? "（" + f.app + "）" : "")),
                h("div", { style: S.muted }, f.path));
            })));
        }
      }

      if (ls && ls.apps && ls.apps.length) {
        inner.push(h("div", { key: "appsTitle", style: { fontWeight: 600, marginTop: 6 } }, "主要占用（按软件）"));
        inner.push(h("ul", { key: "apps", style: S.list },
          ls.apps.slice(0, 10).map(function (app) {
            return h("li", { key: app.name, style: S.appRow },
              h("span", { style: S.appName }, app.name),
              h("span", { style: S.mono }, app.sizeText));
          })));
      }

      if (ls && ls.entries && ls.entries.length) {
        var groups = { SAFE: [], REVIEW: [], MOVE: [], PROTECTED: [] };
        ls.entries.forEach(function (e) { if (groups[e.risk]) groups[e.risk].push(e); });
        ["SAFE", "REVIEW", "MOVE", "PROTECTED"].forEach(function (risk) {
          var list = groups[risk];
          if (!list.length) return;
          inner.push(h("div", { key: "g" + risk, style: { fontWeight: 600, marginTop: 6, color: RISK_COLOR[risk] } },
            (risk === "SAFE" ? "🟢 " : risk === "REVIEW" ? "🟡 " : risk === "MOVE" ? "🔵 " : "🔴 ") + RISK_LABEL[risk] + "（" + list.length + " 项）"));
          inner.push(h("ul", { key: "l" + risk, style: S.list },
            list.slice(0, 6).map(function (e) {
              return h("li", { key: e.path, style: S.li },
                h("span", { style: S.mono }, e.sizeText + "  "),
                h("span", null, (e.app ? e.app + " · " : "") + e.component),
                h("div", { style: S.muted }, e.path));
            })));
          if (list.length > 6) inner.push(h("div", { key: "m" + risk, style: S.muted }, "… 共 " + list.length + " 项"));
        });
      }

      inner.push(h("div", { key: "hint", style: Object.assign({}, S.muted, { marginTop: 8, fontSize: 11 }) },
        "完整报告：在对话中发送「扫描C盘」，模型会调用 disk_doctor 生成详细分析。本面板与工具均为只读，不会删除任何文件。"));

      children.push(h("div", { key: "panel", style: S.panel }, inner));
      return h("div", null, children);
    }

    // ── 工具调用卡片（扫描报告摘要） ────────────────────────────────────────
    function flatText(block) {
      try {
        if (!block) return "";
        if (typeof block === "string") return block;
        if (Array.isArray(block)) return block.map(flatText).join("\n");
        if (block.content) {
          if (typeof block.content === "string") return block.content;
          if (Array.isArray(block.content)) return block.content.map(flatText).join("\n");
        }
        return "";
      } catch { return ""; }
    }

    function parseSummary(md) {
      try {
        var cap = { total: "", used: "", free: "", critical: false };
        var cm = md.match(/总容量：\*\*([^*]+)\*\*[\s\S]*?已使用：\*\*([^*]+)\*\*[\s\S]*?剩余：\*\*([^*]+)\*\*/);
        if (cm) { cap.total = cm[1]; cap.used = cm[2]; cap.free = cm[3]; }
        var totals = { safe: "", review: "", move: "", protected: "" };
        var tm = md.match(/可安全清理：\*\*([^*]+)\*\*/);
        var rm = md.match(/需确认：\*\*([^*]+)\*\*/);
        var mm = md.match(/建议迁移：\*\*([^*]+)\*\*/);
        var pm = md.match(/系统保护[^：]*：\*\*([^*]+)\*\*/);
        if (tm) totals.safe = tm[1];
        if (rm) totals.review = rm[1];
        if (mm) totals.move = mm[1];
        if (pm) totals.protected = pm[1];
        var apps = [];
        var am = md.match(/## 主要占用（按软件）\n([\s\S]*?)(?=\n## |$)/);
        if (am) {
          am[1].split("\n").forEach(function (line) {
            var m = /^\*\*(?:[^\s]+ )?([^*]+?)\*\* — (.+)$/.exec(line.trim());
            if (m && apps.length < 12) apps.push({ name: m[1].trim(), size: m[2].trim() });
          });
        }
        return { cap: cap, totals: totals, apps: apps };
      } catch { return null; }
    }

    function Chip2(label, value, color) {
      return h("span", { style: Object.assign({}, S.chip, color ? { color: color } : {}) },
        h("span", { style: S.muted }, label + " "), value);
    }

    function DiskDoctorCard(props) {
      try {
        var block = props.block;
        var text = flatText(block);
        var summary = parseSummary(text);
        var collapsedState = useState(false);
        var collapsed = collapsedState[0];
        var setCollapsed = collapsedState[1];
        var children = [];
        if (block && (block.isError || block.error)) {
          children.push(h("div", null, "❌ 扫描失败"));
          children.push(h("pre", { style: S.pre }, text));
          return h("div", { style: S.panel }, children);
        }
        if (!summary) {
          return h("div", { style: S.panel }, h("pre", { style: S.pre }, text));
        }
        var cap = summary.cap, totals = summary.totals, apps = summary.apps;
        children.push(h("div", { style: { fontWeight: 600, fontSize: 14 } }, "🧭 磁盘体检 · C 盘"));
        children.push(h("div", { style: S.row },
          cap.total ? Chip2("总", cap.total) : null,
          cap.used ? Chip2("已用", cap.used) : null,
          cap.free ? Chip2("剩余", cap.free, cap.critical ? "#e5484d" : undefined) : null,
          cap.critical ? h("span", { style: { color: "#e5484d" } }, "⚠️ 空间紧张") : null));
        children.push(h("div", { style: S.row },
          totals.safe ? Chip2("🟢 可清", totals.safe) : null,
          totals.review ? Chip2("🟡 需确认", totals.review) : null,
          totals.move ? Chip2("🔵 可迁移", totals.move) : null,
          totals.protected ? Chip2("🔴 系统", totals.protected) : null));
        if (apps.length) {
          children.push(h("div", { style: { fontWeight: 600, marginTop: 6 } }, "主要占用"));
          apps.slice(0, collapsed ? 3 : 8).forEach(function (app) {
            children.push(h("div", { key: app.name, style: S.appRow },
              h("span", { style: S.appName }, app.name),
              h("span", { style: S.mono }, app.size)));
          });
          if (apps.length > 8) children.push(h("button", {
            type: "button",
            style: { background: "none", border: "none", color: "var(--dsw-alias-state-business-primary, #0b6bcb)", cursor: "pointer", padding: 0, fontSize: 12 },
            onClick: function () { setCollapsed(!collapsed); },
          }, collapsed ? "展开全部 ▾" : "收起 ▴"));
        }
        children.push(h("div", { style: Object.assign({}, S.muted, { fontSize: 11, marginTop: 6 }) },
          "完整报告见上方消息。本工具只读分析，不会删除任何文件。"));
        return h("div", { style: S.panel }, children);
      } catch (e) {
        return h("div", { style: S.panel }, h("pre", { style: S.pre }, String(e && e.message || e)));
      }
    }

    // ── 插件入口 ─────────────────────────────────────────────────────────────
    return {
      name: "disk-doctor",
      apply(ctx) {
        try {
          var slots = ctx.get("slots");
          if (slots === undefined) return;
          slots.inject("sidebar.footer.action", function () {
            return slots.register(
              { name: "sidebar.footer.action", id: "disk-doctor-panel" },
              DiskDoctorPanel
            );
          });
          slots.inject("tool.call.toolview", function () {
            return slots.register(
              { name: "tool.call.toolview", key: "disk_doctor" },
              DiskDoctorCard
            );
          });
        } catch { /* 注册失败不致命 */ }
      },
    };
  },
});