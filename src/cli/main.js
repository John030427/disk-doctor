// disk-doctor CLI — 独立测试/调试入口（不依赖 DSH）
// 用法：
//   node src/cli/main.js scan                # 全盘扫描（WizTree 优先）
//   node src/cli/main.js scan --csv <file>   # 复用已有 WizTree CSV（测试）
//   node src/cli/main.js entry <path>        # 单路径解析调试
import { scanDrive, analyzeScan, renderMarkdown, buildPayload, resolveEntry, formatSize } from "../core/index.js";
import fs from "node:fs";

async function main() {
  const args = process.argv.slice(2);
  const cmd = args[0] ?? "scan";

  if (cmd === "entry") {
    const p = args[1];
    if (!p) { console.error("usage: entry <path>"); process.exit(1); }
    const e = resolveEntry({ path: p, name: p.split(/[\\/]/).pop(), size: 0, isDirectory: true });
    console.log(JSON.stringify(e, null, 2));
    return;
  }

  if (cmd === "rules") {
    const { APP_TABLE, COMPONENT_RULES, PROTECTED_PATTERNS, USER_SUBDIR_SEMANTICS } = await import("../core/rules.js");
    console.log(`apps=${APP_TABLE.length} componentRules=${COMPONENT_RULES.length} protected=${PROTECTED_PATTERNS.length} userSubdirs=${USER_SUBDIR_SEMANTICS.length}`);
    return;
  }

  if (cmd === "scan") {
    const csvIdx = args.indexOf("--csv");
    const csvPath = csvIdx >= 0 ? args[csvIdx + 1] : null;
    const jsonIdx = args.indexOf("--json");
    const jsonOut = jsonIdx >= 0 ? args[jsonIdx + 1] : null;
    const noWiz = args.includes("--no-wiztree");

    let scan;
    if (csvPath) {
      // 测试模式：复用已有 CSV
      const { parseWizTreeCsv } = await import("../core/wiztree.js");
      const { getVolumeCapacity } = await import("../core/capacity.js");
      const capacity = await getVolumeCapacity("C:\\");
      const t0 = Date.now();
      const parsed = await parseWizTreeCsv(csvPath, { minFileSize: 200 * 1024 * 1024 });
      scan = {
        source: { kind: "wiztree-csv-test", stats: parsed.stats },
        capacity,
        topDirs: parsed.dirs,
        topFiles: parsed.files,
        allDirs: parsed.dirs,
        allFiles: parsed.files,
        thresholds: { bigDirBytes: 500e6, knownDirBytes: 40e6, minFileBytes: 200e6 },
        elapsedMs: Date.now() - t0,
        scannedAt: new Date().toISOString(),
        os: { homedir: process.env.USERPROFILE, username: process.env.USERNAME },
      };
      console.error(`parsed ${parsed.stats.rows} rows (${parsed.dirs.length} dirs, ${parsed.files.length} big files) in ${Date.now() - t0}ms`);
    } else {
      scan = await scanDrive({ root: "C:\\", useWizTree: !noWiz, onProgress: (p) => console.error(`[${p.stage}] ${p.message ?? ""}`) });
    }

    const analysis = analyzeScan(scan);
    // 快照对比（与 host 插件同逻辑）
    const { loadSnapshots, saveSnapshot, summarize, diffSnapshots, diffPayload } = await import("../core/snapshot.js").then(async (m) => {
      const d = await import("../core/diff.js");
      return { loadSnapshots: m.loadSnapshots, saveSnapshot: m.saveSnapshot, summarize: m.summarize, diffSnapshots: d.diffSnapshots, diffPayload: d.diffPayload };
    });
    const history = loadSnapshots();
    const prev = history.length ? history[history.length - 1] : null;
    const cur = summarize(analysis);
    const diff = diffSnapshots(prev, cur);
    saveSnapshot(cur);
    analysis.diffPayload = diffPayload(diff);
    const markdown = renderMarkdown(analysis, diff);
    console.log(markdown);

    if (jsonOut) {
      fs.writeFileSync(jsonOut, JSON.stringify(buildPayload(analysis), null, 2));
      console.error(`\nJSON -> ${jsonOut}`);
    }
    return;
  }

  console.error(`unknown command: ${cmd}`);
  process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });