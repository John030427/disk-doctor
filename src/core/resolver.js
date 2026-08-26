// disk-doctor core — 解析管道：Application → Component → DataType → 风险
// 顺序遵循 PLAN §17：静态规则 → 路径规则 → 软件规则 → 文件特征。（LLM 仅作辅助解释，本版全静态规则）
import {
  normalizePath,
  pathSegments,
  resolveApplication,
  resolveUserSubdir,
  resolveProtected,
  matchComponentRule,
} from "./rules.js";
import { RISK_ICON, RISK_LABEL, RECOMMENDATION_LABEL } from "./types.js";

// 文件名/目录名特征 → 安全等级强制规则（文件特征层）
// 凭据/密钥类规则置于最前（即使很小也必须保护）
const NAME_OVERRIDES = [
  { match: /^\.(credentials|credentials\.\w+|auth\.json|tokens?\.json)$/i, risk: "PROTECTED", component: "凭据文件", type: "configuration",
    desc: "认证凭据文件", reason: "包含登录凭据/令牌，属于敏感数据。", impact: "删除将丢失凭据，需重新登录。", rec: "keep" },
  { match: /^\.sandbox.*/i, risk: "PROTECTED", component: "沙箱/隔离数据", type: "configuration",
    desc: "沙箱隔离数据", reason: "包含隔离环境数据或密钥。", impact: "删除可能损坏当前环境。", rec: "keep" },
  { match: /^(id_rsa|id_ed25519|id_ecdsa)$/, risk: "PROTECTED", component: "SSH 私钥", type: "configuration",
    desc: "SSH 私钥", reason: "私钥泄露/删除都会造成严重安全影响。", impact: "无法恢复，远程访问失效。", rec: "keep" },
  { match: /^.*(secret|token|credential).*\.(json|txt|env|config|toml|yaml|yml)$/i, risk: "PROTECTED", component: "密钥/令牌文件", type: "configuration",
    desc: "含密钥/令牌字样的配置文件", reason: "文件名暗示包含敏感凭据。", impact: "删除将丢失凭据。", rec: "keep" },
  { match: /^\.git$/, risk: "PROTECTED", component: ".git (Git 历史)", type: "user-data",
    desc: "Git 版本历史目录", reason: "包含完整版本历史；删除会使历史不可恢复。", impact: "如需瘦身应使用 git gc 而非删除。", rec: "keep" },
  { match: /^node_modules$/, risk: "REVIEW", component: "node_modules", type: "development",
    desc: "Node.js 依赖目录", reason: "可 npm/pnpm install 重新安装，但删除是用户决策（可能用于离线开发）。", impact: "对应项目需重新安装依赖。", rec: "review" },
  { match: /^(\.venv|venv|virtualenv|\.conda|env)$/, risk: "REVIEW", component: "Python 虚拟环境", type: "development",
    desc: "Python 虚拟环境", reason: "包含已安装包，删除后需重建环境。", impact: "项目需重建环境并重装依赖。", rec: "review" },
  { match: /^\.(env|env\.\w+)$/, risk: "PROTECTED", component: "环境变量文件", type: "configuration",
    desc: "环境变量/密钥文件", reason: "可能包含 API 密钥等敏感配置。", impact: "删除会丢失敏感配置并可能使项目无法运行。", rec: "keep" },
  { match: /^\.ssh$/, risk: "PROTECTED", component: "SSH 密钥目录", type: "configuration",
    desc: "SSH 密钥", reason: "包含私钥，删除会造成远程访问失效。", impact: "无法恢复私钥。", rec: "keep" },
  { match: /^(credentials|credential|keyring|wallet|secrets|\.aws|\.azure|\.gcloud)$/, risk: "PROTECTED", component: "凭据/密钥目录", type: "configuration",
    desc: "云/凭据数据", reason: "包含访问凭据。", impact: "删除后相关服务需要重新认证。", rec: "keep" },
  { match: /^.*\.(db|sqlite|sqlite3)$/i, risk: "REVIEW", component: "数据库文件", type: "database",
    desc: "SQLite/数据库文件", reason: "可能包含用户数据，无法确认内容，禁止按体积大小判定。", impact: "删除将丢失该数据库全部数据。", rec: "review" },
  { match: /^__pycache__$/, risk: "SAFE", component: "__pycache__", type: "cache",
    desc: "Python 字节码缓存", reason: "自动重新生成。", impact: "重新生成。", rec: "delete" },
  { match: /^(\.next|\.nuxt|dist|build|out)$/, risk: "REVIEW", component: "构建输出目录", type: "development",
    desc: "前端/构建产物", reason: "可重新构建，但属于项目目录内容，删除是用户决策。", impact: "需重新 npm run build。", rec: "review" },
  { match: /^(\.cache)$/, risk: "REVIEW", component: ".cache 目录", type: "cache",
    desc: "缓存目录", reason: "多为缓存，但需按子目录确认归属软件。", impact: "可能影响对应软件。", rec: "review" },
];

// 应用已识别但无组件规则命中时的兜底描述
const APP_UNKNOWN_COMPONENT = {
  component: "未知数据目录",
  type: "unknown",
  desc: "该软件下暂无法可靠识别的数据目录",
  reason: "无法可靠确定用途；需要进一步检查目录结构后再判断。",
  impact: "不确定；为避免误伤，建议保留。",
};

/**
 * 解析一个目录/文件条目，输出完整 DiskEntry 判定字段。
 * @param {{path:string, name:string, isDirectory:boolean, size:number, fileCount?:number, modifiedAt?:string}} entry
 */
export function resolveEntry(entry) {
  const npath = normalizePath(entry.path);
  const name = entry.name || basename(npath) || entry.path;
  const isDir = entry.isDirectory !== false;

  // 0) 系统保护文件/目录（任意路径，全局规则）
  const prot = resolveProtected(npath);
  if (prot) {
    return {
      ...entry, name, risk: "PROTECTED", recommendation: "keep",
      application: appOf(npath, "windows"),
      component: prot.component, dataType: "system",
      description: prot.desc, reason: prot.reason,
      deletionImpact: "不能删除。",
      migration: undefined,
    };
  }

  // 0.5) 已安装程序目录（Program Files / ProgramData / WindowsApps 下的任何内容 → PROTECTED）
  const install = detectInstallDir(npath);
  if (install) {
    return {
      ...entry, name, risk: "PROTECTED", recommendation: "keep",
      application: install.appKey === "windowsapps" ? null : { key: "program-files", name: "Program Files", category: "system" },
      component: install.component, dataType: "system",
      description: install.desc, reason: install.reason,
      deletionImpact: "不能删除（涉及已安装程序完整性）。",
      migration: undefined,
    };
  }

  // 1) 文件名/目录名特征（文件特征层，优先级高）
  for (const o of NAME_OVERRIDES) {
    if (o.match.test(name)) {
      const app = resolveApplication(npath);
      return {
        ...entry, name, risk: o.risk, recommendation: o.rec,
        application: app ? { key: app.key, name: app.name, category: app.category } : null,
        component: o.component, dataType: o.type,
        description: o.desc, reason: o.reason, deletionImpact: o.impact,
        migration: undefined,
      };
    }
  }

  // 2) 应用归属
  const app = resolveApplication(npath);
  if (app) {
    // 系统类应用默认 PROTECTED（windows / program-files / programdata / recovery）
    if (["windows", "program-files", "programdata", "recovery"].includes(app.key)) {
      const top = firstSegmentAfterRoot(npath, app.root) || app.name;
      return {
        ...entry, name, risk: "PROTECTED", recommendation: "keep",
        application: { key: app.key, name: app.name, category: app.category },
        component: top, dataType: "system",
        description: app.key === "windows" ? "Windows 系统目录" : `${app.name} 目录`,
        reason: app.key === "windows"
          ? "系统组件或运行文件，盲目删除可能导致系统损坏。"
          : "已安装程序目录，删除会使程序失效；应用使用官方卸载流程。",
        deletionImpact: "不能删除（涉及系统/程序完整性）。",
        migration: undefined,
      };
    }
    const rule = matchComponentRule(app.key, npath);
    if (rule) {
      return {
        ...entry, name, risk: rule.risk, recommendation: rule.rec,
        application: { key: app.key, name: app.name, category: app.category },
        component: rule.component, dataType: rule.type,
        description: rule.desc, reason: rule.reason, deletionImpact: rule.impact,
        migration: rule.migration,
      };
    }
    // 应用确定、组件未知 → 保守 REVIEW（PLAN §3/§19）
    return {
      ...entry, name, risk: "REVIEW", recommendation: "review",
      application: { key: app.key, name: app.name, category: app.category },
      component: APP_UNKNOWN_COMPONENT.component, dataType: APP_UNKNOWN_COMPONENT.type,
      description: APP_UNKNOWN_COMPONENT.desc, reason: APP_UNKNOWN_COMPONENT.reason,
      deletionImpact: APP_UNKNOWN_COMPONENT.impact,
      migration: undefined,
    };
  }

  // 3) 用户主目录子目录语义（Downloads/Documents/Desktop…）——仅限第一层（根部）
  const userSub = resolveUserSubdir(npath);
  if (userSub?.isRoot) {
    return {
      ...entry, name, risk: userSub.risk, recommendation: userSub.rec,
      application: { key: userSub.app, name: displayAppName(userSub), category: "user" },
      component: userSub.component, dataType: userSub.type,
      description: userSub.desc, reason: userSub.reason, deletionImpact: userSub.impact,
      migration: undefined,
    };
  }

  // 3.5) 未识别应用的通用规则（Temp 等全局路径特征）——先于 AppData 未知目录判定
  const generic = matchComponentRule(null, npath);
  if (generic) {
    return {
      ...entry, name, risk: generic.risk, recommendation: generic.rec,
      application: null, component: generic.component, dataType: generic.type,
      description: generic.desc, reason: generic.reason, deletionImpact: generic.impact,
      migration: generic.migration,
    };
  }

  // 3.6) AppData 下未识别应用目录：以目录名作为展示名（PLAN §19：SomeApp → 未知数据目录 → REVIEW）
  const appdataApp = detectUnknownAppDataApp(npath);
  if (appdataApp) {
    return {
      ...entry, name, risk: "REVIEW", recommendation: "review",
      application: { key: `appdata-${appdataApp.name.toLowerCase()}`, name: appdataApp.name, category: "application" },
      component: "未知数据目录",
      dataType: "unknown",
      description: `${appdataApp.name} 的数据目录（AppData）`,
      reason: "无法可靠确定该目录用途；需要进一步检查目录结构后再判断，禁止猜测。",
      deletionImpact: "不确定；可能影响该应用的配置、账号或数据。",
      migration: undefined,
    };
  }

  // 4) 完全未知 → REVIEW（PLAN §6：无法证明安全 = REVIEW）
  return {
    ...entry, name, risk: "REVIEW", recommendation: "review",
    application: null,
    component: isDir ? "未知目录" : "未知文件",
    dataType: "unknown",
    description: isDir ? "无法归属到已知软件的目录" : "无法归属到已知软件的文件",
    reason: "无法可靠确定其用途与所有者；禁止猜测。",
    deletionImpact: "不确定；为避免误伤，建议保留或进一步检查。",
    migration: undefined,
  };
}

// 应用名展示辅助：用户子目录语义用组件名作应用名
function displayAppName(userSub) {
  switch (userSub.app) {
    case "user-downloads": return "下载 (Downloads)";
    case "user-desktop": return "桌面 (Desktop)";
    case "user-documents": return "文档 (Documents)";
    case "user-pictures": return "图片 (Pictures)";
    case "user-videos": return "视频 (Videos)";
    case "user-music": return "音乐 (Music)";
    case "user-cache": return "用户缓存 (~/.cache)";
    case "user-appdata": return "AppData";
    default: return userSub.component;
  }
}

// 已安装程序目录检测：返回 { component, desc, reason, appKey } 或 null
function detectInstallDir(npath) {
  const isWa = npath.includes("/windowsapps/");
  if (isWa) {
    const idx = npath.indexOf("/windowsapps/") + "/windowsapps/".length;
    const pkg = npath.slice(idx).split("/")[0] || "WindowsApps 应用";
    const nice = pkg.split("_")[0];
    return {
      component: `${nice}（Microsoft Store 应用）`,
      desc: "Microsoft Store 应用包文件",
      reason: "商店应用安装文件，删除会使应用失效，请从「设置→应用」卸载。",
      appKey: "windowsapps",
    };
  }
  const isPf = npath.startsWith("c:/program files/") || npath.startsWith("c:/program files (x86)/");
  const isPd = npath.startsWith("c:/programdata/");
  if (isPf) {
    const rel = npath.replace(/^c:\/program files( \(x86\))?\//, "");
    const firstApp = rel.split("/")[0] || "已安装程序";
    return {
      component: `${firstApp}（已安装程序）`,
      desc: "已安装应用程序文件",
      reason: "程序二进制与资源文件；删除会使程序失效，应使用官方卸载流程。",
      appKey: "program-files",
    };
  }
  if (isPd) {
    return {
      component: "ProgramData 程序数据",
      desc: "程序共享数据目录",
      reason: "多个程序依赖的共享数据，删除可能破坏相关程序。",
      appKey: "programdata",
    };
  }
  return null;
}

// AppData 下未识别应用目录检测：
//  c:/users/<name>/appdata/{local|roaming|locallow}/<App> 或 local/programs/<App>
function detectUnknownAppDataApp(npath) {
  const seg = pathSegments(npath);
  if (seg[0] !== "c:" || seg[1] !== "users" || seg[3] !== "appdata") return null;
  if (seg.length < 6) return null;
  const s = seg[4];
  if (s !== "local" && s !== "roaming" && s !== "locallow") return null;
  let appSeg = seg[5];
  if (appSeg === "programs" && seg.length >= 7) appSeg = seg[6]; // local/programs/<App>
  if (!appSeg || appSeg === "packages") return null;
  // 排除已识别的（调用方在 resolveApplication 之后才会走到这里）
  return { name: capitalize(appSeg) };
}

function capitalize(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function appOf(_npath, key) {
  return { key, name: key === "windows" ? "Windows" : key, category: "system" };
}

function basename(npath) {
  const seg = npath.split("/").filter(Boolean);
  return seg.length ? seg[seg.length - 1] : npath;
}

function firstSegmentAfterRoot(npath, root) {
  if (npath === root) return null;
  const rest = npath.slice(root.length).replace(/^\/+/, "");
  const seg = rest.split("/").filter(Boolean);
  return seg.length ? seg[0] : null;
}

// ─────────────────────────────────────────────────────────────────────────────
// 解释生成（PLAN §18：每条结果回答五个问题）
// ─────────────────────────────────────────────────────────────────────────────

export function explainEntry(entry) {
  const app = entry.application?.name ?? "未知";
  const icon = RISK_ICON[entry.risk] ?? "🟡";
  const label = RISK_LABEL[entry.risk] ?? "需要确认";
  const recLabel = RECOMMENDATION_LABEL[entry.recommendation] ?? "review";
  const lines = [];
  lines.push(`${app}`);
  lines.push("");
  lines.push(`组件：${entry.component ?? "未知"}`);
  lines.push(`类型：${entry.dataType ?? "unknown"}`);
  lines.push(`路径：${entry.path}`);
  lines.push(`大小：${entry.sizeText ?? entry.size}`);
  lines.push(`状态：${icon} ${label}`);
  lines.push("");
  lines.push(`作用：${entry.description ?? "无法确定"}`);
  lines.push(`原因：${entry.reason ?? "无法确定"}`);
  if (entry.deletionImpact) lines.push(`删除影响：${entry.deletionImpact}`);
  if (entry.migration) lines.push(`迁移建议：${entry.migration}`);
  lines.push(`建议操作：${recLabel}`);
  return lines.join("\n");
}