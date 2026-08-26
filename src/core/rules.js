// disk-doctor core — 知识库：应用归属表 + 组件规则 + 全局保护模式
//
// 来源声明：
//  - 结构借鉴 WhiteMinds/disk-space-analyzer-skill (MIT) 的 CLEANABLE_PATTERNS 思路；
//  - 路径清单参考 guhcostan/windows-cleaner-cli (MIT) 的 dev-cache 路径表；
//  - 未复制 MoscaDotTo/Winapp2 (CC BY-SA 4.0) 的任何规则内容，仅借鉴"应用→路径集合"建模。
//  - AI Agent 目录（.cursor/.codex/.claude 等）为本插件独立调研编写。
//
// 匹配约定：路径先规范化（小写、反斜杠转正斜杠），再做子串/分段匹配。
// 风险分级：SAFE 可删 / REVIEW 需确认 / MOVE 建议迁移 / PROTECTED 不能删（PLAN §6）。

export function normalizePath(p) {
  if (!p) return "";
  return String(p).replace(/\\/g, "/").toLowerCase().replace(/\/+/g, "/");
}

export function pathSegments(npath) {
  return npath.split("/").filter(Boolean);
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. 应用归属表（Application Resolver 的知识来源）
//    key: 内部标识；name: 展示名；category: PLAN §4 的 category；
//    markers: 规范化路径片段（解析时按最长优先匹配，避免 /code 误配 /codeword）
// ─────────────────────────────────────────────────────────────────────────────

export const APP_TABLE = [
  // AI Agent / AI 工具（PLAN §12）
  { key: "cursor", name: "Cursor", category: "ai-agent",
    markers: ["/appdata/roaming/cursor", "/appdata/local/programs/cursor", "/appdata/local/cursor", "/.cursor"] },
  { key: "claude", name: "Claude Desktop", category: "ai-agent",
    markers: ["/appdata/roaming/claude", "/appdata/local/claude"] },
  { key: "claude-code", name: "Claude Code", category: "ai-agent",
    markers: ["/.claude", "/appdata/roaming/claude-code"] },
  { key: "codex", name: "Codex", category: "ai-agent",
    markers: ["/.codex", "/appdata/roaming/codex", "/appdata/local/codex"] },
  { key: "gemini-cli", name: "Gemini CLI", category: "ai-agent",
    markers: ["/.gemini", "/appdata/roaming/gemini", "/appdata/local/gemini", "/.antigravity"] },
  { key: "ollama", name: "Ollama", category: "ai-agent",
    markers: ["/.ollama"] },
  { key: "huggingface", name: "Hugging Face", category: "ai-agent",
    markers: ["/.cache/huggingface"] },
  { key: "torch", name: "PyTorch", category: "ai-agent",
    markers: ["/.cache/torch", "/appdata/local/torch"] },

  // 开发环境（PLAN §11）
  { key: "vscode", name: "Visual Studio Code", category: "developer",
    markers: ["/appdata/roaming/code", "/appdata/local/programs/microsoft vs code", "/appdata/local/programs/vscode", "/.vscode", "/appdata/local/code"] },
  { key: "npm", name: "npm", category: "developer",
    markers: ["/appdata/local/npm-cache", "/appdata/roaming/npm", "/appdata/local/npm", "/.npm"] },
  { key: "pnpm", name: "pnpm", category: "developer",
    markers: ["/appdata/local/pnpm-store", "/appdata/local/pnpm", "/.local/share/pnpm", "/.pnpm-store", "/.pnpm"] },
  { key: "yarn", name: "Yarn", category: "developer",
    markers: ["/appdata/local/yarn", "/appdata/roaming/yarn/cache", "/.yarn"] },
  { key: "pip", name: "pip", category: "developer",
    markers: ["/appdata/local/pip", "/appdata/roaming/pip", "/.cache/pip"] },
  { key: "uv", name: "uv", category: "developer",
    markers: ["/appdata/local/uv", "/.cache/uv", "/.local/share/uv"] },
  { key: "conda", name: "Anaconda/Miniconda", category: "developer",
    markers: ["/appdata/local/conda", "/.conda", "/programdata/anaconda3", "/programdata/miniconda3", "/anaconda3", "/miniconda3"] },
  { key: "cargo", name: "Cargo (Rust)", category: "developer",
    markers: ["/.cargo"] },
  { key: "rustup", name: "rustup", category: "developer",
    markers: ["/.rustup"] },
  { key: "gradle", name: "Gradle", category: "developer",
    markers: ["/.gradle"] },
  { key: "maven", name: "Maven", category: "developer",
    markers: ["/.m2"] },
  { key: "nuget", name: "NuGet", category: "developer",
    markers: ["/.nuget", "/appdata/local/nuget"] },
  { key: "go", name: "Go (Golang)", category: "developer",
    markers: ["/go/pkg", "/go/bin", "/go/src"] },
  { key: "docker", name: "Docker", category: "developer",
    markers: ["/appdata/local/docker", "/.docker"] },
  { key: "wsl", name: "WSL", category: "developer",
    markers: ["/appdata/local/wsl", "/appdata/local/packages/kanwpxvpjsmbu", "/appdata/local/packages/ubuntu", "/appdata/local/packages/theubuntu"] },
  { key: "android-sdk", name: "Android SDK", category: "developer",
    markers: ["/appdata/local/android/sdk", "/android-sdk", "/program files (x86)/android/android sdk"] },
  { key: "jetbrains", name: "JetBrains", category: "developer",
    markers: ["/appdata/roaming/jetbrains", "/appdata/local/jetbrains"] },

  // 浏览器（PLAN §10）
  { key: "chrome", name: "Google Chrome", category: "browser",
    markers: ["/appdata/local/google/chrome", "/appdata/local/google"] },
  { key: "edge", name: "Microsoft Edge", category: "browser",
    markers: ["/appdata/local/microsoft/edge"] },
  { key: "firefox", name: "Mozilla Firefox", category: "browser",
    markers: ["/appdata/roaming/mozilla/firefox"] },
  { key: "brave", name: "Brave", category: "browser",
    markers: ["/appdata/local/bravesoftware", "/appdata/roaming/bravesoftware"] },
  { key: "chromium", name: "Chromium", category: "browser",
    markers: ["/appdata/local/chromium"] },

  // 常用桌面应用
  { key: "nvidia", name: "NVIDIA", category: "application",
    markers: ["/appdata/local/nvidia", "/program files/nvidia corporation"] },
  { key: "discord", name: "Discord", category: "application",
    markers: ["/appdata/roaming/discord", "/appdata/local/discord"] },
  { key: "slack", name: "Slack", category: "application",
    markers: ["/appdata/roaming/slack", "/appdata/local/slack"] },
  { key: "teams", name: "Microsoft Teams", category: "application",
    markers: ["/appdata/local/microsoft/teams", "/appdata/roaming/microsoft/teams"] },
  { key: "spotify", name: "Spotify", category: "application",
    markers: ["/appdata/roaming/spotify", "/appdata/local/spotify"] },
  { key: "tencent", name: "微信 / QQ (Tencent)", category: "application",
    markers: ["/appdata/roaming/tencent", "/appdata/local/tencent", "/program files (x86)/tencent", "/program files/tencent", "/documents/tencent files"] },
  { key: "obs", name: "OBS Studio", category: "application",
    markers: ["/appdata/roaming/obs-studio"] },
  { key: "steam", name: "Steam", category: "application",
    markers: ["/program files (x86)/steam", "/program files/steam", "/steam"] },

  // 系统（PLAN §6 PROTECTED）
  { key: "windows", name: "Windows", category: "system",
    markers: ["/$winreagent", "/windows"] },
  { key: "program-files", name: "Program Files", category: "system",
    markers: ["/program files (x86)", "/program files"] },
  { key: "programdata", name: "ProgramData", category: "system",
    markers: ["/programdata"] },
  { key: "recovery", name: "系统恢复", category: "system",
    markers: ["/recovery"] },
];

// 用户根目录（Users/<name>）下的第一层子目录语义
export const USER_SUBDIR_SEMANTICS = [
  { sub: "downloads", app: "user-downloads", component: "Downloads", type: "user-data", risk: "REVIEW", rec: "review",
    desc: "用户下载目录", reason: "可能包含安装包、资料与重要文件，无法自动判断哪些可删除。", impact: "删除会永久丢失其中的文件，必须逐个确认。" },
  { sub: "desktop", app: "user-desktop", component: "Desktop", type: "user-data", risk: "REVIEW", rec: "review",
    desc: "用户桌面目录", reason: "桌面文件通常是用户主动放置的数据。", impact: "删除会永久丢失文件。" },
  { sub: "documents", app: "user-documents", component: "Documents", type: "user-data", risk: "REVIEW", rec: "review",
    desc: "用户文档目录", reason: "包含用户文档数据。", impact: "删除会永久丢失文档。" },
  { sub: "pictures", app: "user-pictures", component: "Pictures", type: "user-data", risk: "REVIEW", rec: "review",
    desc: "用户图片目录", reason: "包含用户图片数据。", impact: "删除会永久丢失图片。" },
  { sub: "videos", app: "user-videos", component: "Videos", type: "user-data", risk: "REVIEW", rec: "review",
    desc: "用户视频目录", reason: "包含用户视频数据。", impact: "删除会永久丢失视频。" },
  { sub: "music", app: "user-music", component: "Music", type: "user-data", risk: "REVIEW", rec: "review",
    desc: "用户音乐目录", reason: "包含用户音乐数据。", impact: "删除会永久丢失音乐。" },
  { sub: ".cache", app: "user-cache", component: "用户缓存根目录 (~/.cache)", type: "cache", risk: "REVIEW", rec: "review",
    desc: "用户缓存根目录", reason: "内含多个软件缓存（如 huggingface/torch/uv），需按子目录细分判断，不能整体删除。", impact: "整体删除可能影响依赖该缓存的应用。" },
  { sub: "appdata", app: "user-appdata", component: "AppData", type: "runtime", risk: "REVIEW", rec: "review",
    desc: "AppData 根目录", reason: "所有应用数据的总目录，必须按子目录细分分析。", impact: "整体删除将损坏大量应用。" },
];

// ─────────────────────────────────────────────────────────────────────────────
// 2. 组件规则（Component Resolver + Data Type Resolver + Safety Classifier）
//    先匹配的规则生效（数组顺序即优先级，越靠前越具体）。
//    app: 组件规则限定在该应用内生效
//    sub: 规范化路径包含该片段即命中
//    allApps: 无 app 限定时，true 表示对任何路径生效；缺省表示仅对"未识别应用"的路径生效（保守）
// ─────────────────────────────────────────────────────────────────────────────

export const COMPONENT_RULES = [
  // ── Cursor（PLAN §2/§3/§12 核心示例）───────────────────────────────────────
  { app: "cursor", component: "Cache", type: "cache", risk: "SAFE", rec: "delete", sub: "/cache",
    desc: "应用缓存", reason: "运行过程中生成的可重新生成缓存。", impact: "后续使用 Cursor 时会重新生成。" },
  { app: "cursor", component: "Code Cache", type: "cache", risk: "SAFE", rec: "delete", sub: "/code cache",
    desc: "程序代码缓存", reason: "Electron 编译缓存，可重新生成。", impact: "下次启动相关功能时可能重新生成。" },
  { app: "cursor", component: "GPUCache", type: "cache", risk: "SAFE", rec: "delete", sub: "/gpucache",
    desc: "GPU 渲染缓存", reason: "界面渲染缓存，可重新生成。", impact: "重新生成，无数据丢失。" },
  { app: "cursor", component: "CachedData", type: "cache", risk: "SAFE", rec: "delete", sub: "/cacheddata",
    desc: "代码分析缓存", reason: "可重新生成的分析缓存。", impact: "下次运行相关功能时重新生成。" },
  { app: "cursor", component: "logs", type: "logs", risk: "SAFE", rec: "delete", sub: "/logs",
    desc: "日志目录", reason: "运行日志，删除不影响功能。", impact: "仅丢失历史日志（排查问题可能需要）。" },
  { app: "cursor", component: "Crashpad", type: "runtime", risk: "SAFE", rec: "delete", sub: "/crashpad",
    desc: "崩溃转储", reason: "崩溃报告缓存，可安全清理。", impact: "仅丢失历史崩溃报告。" },
  { app: "cursor", component: "Temporary", type: "temporary", risk: "SAFE", rec: "delete", sub: "/tmp",
    desc: "临时目录", reason: "运行期临时文件。", impact: "自动重建。" },
  { app: "cursor", component: "workspaceStorage", type: "workspace-data", risk: "REVIEW", rec: "review", sub: "/workspacestorage",
    desc: "工作区状态数据", reason: "包含各工作区的窗口布局、备份与扩展状态；其中可能有未提交到磁盘的自动备份。", impact: "可能导致部分项目工作区状态、扩展状态丢失。" },
  { app: "cursor", component: "globalStorage", type: "workspace-data", risk: "REVIEW", rec: "review", sub: "/globalstorage",
    desc: "扩展全局数据", reason: "包含扩展的全局状态与设置备份，可能不仅包含缓存。", impact: "删除可能导致扩展状态与设置丢失。" },
  { app: "cursor", component: "extensions", type: "user-data", risk: "REVIEW", rec: "review", sub: "/extensions",
    desc: "已安装扩展", reason: "包含用户安装的扩展本体，删除需要重新安装。", impact: "对应扩展功能失效，需重装。" },
  { app: "cursor", component: "settings.json", type: "configuration", risk: "PROTECTED", rec: "keep", sub: "/user/settings.json",
    desc: "用户设置文件", reason: "包含用户个性化配置（主题、快捷键、代理等）。", impact: "删除将丢失全部 Cursor 设置。" },
  { app: "cursor", component: "keybindings.json", type: "configuration", risk: "PROTECTED", rec: "keep", sub: "/user/keybindings.json",
    desc: "快捷键配置", reason: "包含用户自定义快捷键。", impact: "删除将重置快捷键。" },
  { app: "cursor", component: "state.vscdb", type: "database", risk: "REVIEW", rec: "review", sub: "/state.vscdb",
    desc: "状态数据库", reason: "SQLite 状态库，含 UI 状态与部分数据。", impact: "删除将重置界面状态；不包含项目源码。" },

  // VS Code（Electron 同构语义）
  { app: "vscode", component: "Cache", type: "cache", risk: "SAFE", rec: "delete", sub: "/cache",
    desc: "应用缓存", reason: "可重新生成的应用缓存。", impact: "后续使用 VS Code 时重新生成。" },
  { app: "vscode", component: "CachedData", type: "cache", risk: "SAFE", rec: "delete", sub: "/cacheddata",
    desc: "代码分析缓存", reason: "可重新生成。", impact: "重新生成。" },
  { app: "vscode", component: "Code Cache", type: "cache", risk: "SAFE", rec: "delete", sub: "/code cache",
    desc: "程序代码缓存", reason: "Electron 编译缓存。", impact: "重新生成。" },
  { app: "vscode", component: "GPUCache", type: "cache", risk: "SAFE", rec: "delete", sub: "/gpucache",
    desc: "GPU 渲染缓存", reason: "可重新生成。", impact: "重新生成。" },
  { app: "vscode", component: "logs", type: "logs", risk: "SAFE", rec: "delete", sub: "/logs",
    desc: "日志目录", reason: "运行日志。", impact: "仅丢失历史日志。" },
  { app: "vscode", component: "workspaceStorage", type: "workspace-data", risk: "REVIEW", rec: "review", sub: "/workspacestorage",
    desc: "工作区状态数据", reason: "包含工作区状态与自动备份。", impact: "可能丢失工作区状态。" },
  { app: "vscode", component: "globalStorage", type: "workspace-data", risk: "REVIEW", rec: "review", sub: "/globalstorage",
    desc: "扩展全局数据", reason: "扩展全局状态。", impact: "可能丢失扩展状态。" },
  { app: "vscode", component: "extensions", type: "user-data", risk: "REVIEW", rec: "review", sub: "/extensions",
    desc: "已安装扩展", reason: "用户安装的扩展本体。", impact: "需重新安装。" },
  { app: "vscode", component: "settings.json", type: "configuration", risk: "PROTECTED", rec: "keep", sub: "/user/settings.json",
    desc: "用户设置文件", reason: "用户配置。", impact: "丢失全部设置。" },
  { app: "vscode", component: "state.vscdb", type: "database", risk: "REVIEW", rec: "review", sub: "/state.vscdb",
    desc: "状态数据库", reason: "SQLite 状态库。", impact: "重置界面状态。" },

  // Claude Desktop / Claude Code / Codex / Gemini（PLAN §12：禁止整目录一刀切）
  { app: "claude", component: "Cache", type: "cache", risk: "SAFE", rec: "delete", sub: "/cache",
    desc: "Electron 应用缓存", reason: "可重新生成的缓存。", impact: "重新生成。" },
  { app: "claude", component: "Code Cache / GPUCache", type: "cache", risk: "SAFE", rec: "delete", sub: "/gpucache",
    desc: "代码/GPU 缓存", reason: "可重新生成。", impact: "重新生成。" },
  { app: "claude", component: "logs", type: "logs", risk: "SAFE", rec: "delete", sub: "/logs",
    desc: "日志目录", reason: "运行日志，不包含对话记录。", impact: "仅丢失历史日志。" },
  { app: "claude", component: "Local Storage / IndexedDB", type: "runtime", risk: "REVIEW", rec: "review", sub: "/local storage",
    desc: "浏览器端本地存储", reason: "可能包含界面状态或缓存数据；无法确定是否包含会话数据。", impact: "重置界面状态，可能影响会话展示。" },
  { app: "claude-code", component: "会话数据", type: "user-data", risk: "REVIEW", rec: "review", sub: "/sessions",
    desc: "CLI 会话记录", reason: "包含过去的对话/会话记录。", impact: "删除后历史会话丢失，无法恢复。", migration: "如已配置云同步，本地删除不影响云端。" },
  { app: "claude-code", component: "缓存", type: "cache", risk: "SAFE", rec: "delete", sub: "/cache",
    desc: "CLI 缓存", reason: "可重新生成的缓存数据。", impact: "重新生成。" },
  { app: "claude-code", component: "粘贴缓存", type: "cache", risk: "SAFE", rec: "delete", sub: "/paste-cache",
    desc: "粘贴/临时内容缓存", reason: "可重新生成的缓存。", impact: "重新生成。" },
  { app: "claude-code", component: "文件历史", type: "user-data", risk: "REVIEW", rec: "review", sub: "/file-history",
    desc: "文件快照历史", reason: "包含对话中编辑文件的快照，删除后无法恢复历史版本。", impact: "历史文件快照丢失。" },
  { app: "claude-code", component: "配置目录", type: "configuration", risk: "PROTECTED", rec: "keep", sub: "/settings.json",
    desc: "CLI 配置文件", reason: "包含 API 相关配置与用户设置。", impact: "删除将丢失配置。" },
  { app: "claude-code", component: "终端快照", type: "runtime", risk: "REVIEW", rec: "review", sub: "/shell-snapshots",
    desc: "终端会话快照", reason: "包含历史会话的终端状态展开数据。", impact: "仅影响历史会话状态还原。" },
  { app: "codex", component: "logs", type: "logs", risk: "SAFE", rec: "delete", sub: "/log",
    desc: "日志目录", reason: "运行日志。", impact: "仅丢失历史日志。" },
  { app: "codex", component: "缓存目录", type: "cache", risk: "SAFE", rec: "delete", sub: "/cache",
    desc: "Codex 缓存", reason: "运行缓存，可重新生成。", impact: "重新生成。" },
  { app: "codex", component: "临时目录", type: "temporary", risk: "SAFE", rec: "delete", sub: "/.tmp",
    desc: "临时文件", reason: "可安全清理的临时文件。", impact: "自动重建。" },
  { app: "codex", component: "临时目录", type: "temporary", risk: "SAFE", rec: "delete", sub: "/tmp",
    desc: "临时文件", reason: "可安全清理的临时文件。", impact: "自动重建。" },
  { app: "codex", component: "浏览器数据", type: "user-data", risk: "REVIEW", rec: "review", sub: "/browser",
    desc: "内置浏览器 Profile 数据", reason: "包含浏览器登录态/站点数据，删除需重新登录。", impact: "相关站点登录态丢失。" },
  { app: "codex", component: "状态数据库 (logs_*.sqlite)", type: "database", risk: "REVIEW", rec: "review", sub: "sqlite",
    desc: "Codex 状态数据库", reason: "包含运行状态/日志库，删除会丢失历史记录索引。", impact: "历史会话索引丢失（会话文件本身另存）。" },
  { app: "codex", component: "会话历史", type: "user-data", risk: "REVIEW", rec: "review", sub: "/sessions",
    desc: "会话历史数据", reason: "包含过去的对话记录与项目历史。", impact: "删除后历史会话丢失，无法恢复。" },
  { app: "codex", component: "配置目录", type: "configuration", risk: "PROTECTED", rec: "keep", sub: "/config.toml",
    desc: "配置文件", reason: "包含用户配置。", impact: "删除将丢失配置。" },
  { app: "codex", component: "认证凭据", type: "configuration", risk: "PROTECTED", rec: "keep", sub: "/auth",
    desc: "登录凭据", reason: "包含登录令牌。", impact: "删除将需要重新登录。" },
  { app: "codex", component: "项目历史", type: "user-data", risk: "REVIEW", rec: "review", sub: "/projects",
    desc: "项目漫游历史数据", reason: "包含项目级历史记录。", impact: "可能丢失项目历史。" },
  { app: "gemini-cli", component: "数据目录", type: "user-data", risk: "REVIEW", rec: "review", sub: "",
    desc: "Gemini CLI 数据目录", reason: "未能确认内容细节，保守按需确认处理。", impact: "可能影响会话与配置。" },
  { app: "gemini-cli", component: "配置", type: "configuration", risk: "PROTECTED", rec: "keep", sub: "/settings",
    desc: "配置文件", reason: "包含用户配置与凭据。", impact: "删除将丢失配置。" },

  // 浏览器（PLAN §10：同应用不同组件不同标记）
  { app: "chrome", component: "Cache", type: "cache", risk: "SAFE", rec: "delete", sub: "default/cache",
    desc: "网页缓存", reason: "可重新生成的网页缓存。", impact: "重新下载缓存，不影响书签/密码。" },
  { app: "chrome", component: "Code Cache", type: "cache", risk: "SAFE", rec: "delete", sub: "code cache",
    desc: "JS 代码缓存", reason: "可重新生成。", impact: "重新生成。" },
  { app: "chrome", component: "GPUCache", type: "cache", risk: "SAFE", rec: "delete", sub: "/gpucache",
    desc: "GPU 渲染缓存", reason: "可重新生成。", impact: "重新生成。" },
  { app: "chrome", component: "Service Worker / CacheStorage", type: "runtime", risk: "SAFE", rec: "delete", sub: "/service worker",
    desc: "Service Worker 数据", reason: "网页运行时缓存。", impact: "网站可能临时离线能力下降。" },
  { app: "chrome", component: "CacheStorage / File System", type: "cache", risk: "SAFE", rec: "delete", sub: "/cachestorage",
    desc: "网页 Cache Storage", reason: "网站声明的缓存。", impact: "网站重新缓存。" },
  { app: "chrome", component: "blob_storage", type: "runtime", risk: "SAFE", rec: "delete", sub: "/blob_storage",
    desc: "Blob 临时存储", reason: "运行时临时数据。", impact: "重新生成。" },
  { app: "chrome", component: "DawnCache/ShaderCache", type: "cache", risk: "SAFE", rec: "delete", sub: "/shadercache",
    desc: "着色器缓存", reason: "GPU 着色器编译缓存。", impact: "重新生成。" },
  { app: "chrome", component: "History", type: "user-data", risk: "REVIEW", rec: "review", sub: "default/history",
    desc: "浏览历史", reason: "网页浏览历史记录。", impact: "删除后历史记录丢失；不影响书签密码。" },
  { app: "chrome", component: "Cookies", type: "user-data", risk: "REVIEW", rec: "review", sub: "default/cookies",
    desc: "Cookie", reason: "网站登录态与偏好，删除后需要重新登录。", impact: "所有网站需要重新登录。" },
  { app: "chrome", component: "Login Data", type: "configuration", risk: "PROTECTED", rec: "keep", sub: "login data",
    desc: "保存的账户密码", reason: "包含保存的登录凭据（加密）。", impact: "删除将丢失保存的密码。" },
  { app: "chrome", component: "Bookmarks", type: "user-data", risk: "PROTECTED", rec: "keep", sub: "default/bookmarks",
    desc: "书签", reason: "用户书签数据。", impact: "删除将丢失书签（若未同步）。" },
  { app: "chrome", component: "Preferences", type: "configuration", risk: "PROTECTED", rec: "keep", sub: "/preferences",
    desc: "浏览器配置", reason: "浏览器设置与扩展启用状态。", impact: "删除将重置浏览器设置。" },
  { app: "chrome", component: "Extensions", type: "user-data", risk: "REVIEW", rec: "review", sub: "/extensions",
    desc: "扩展数据", reason: "扩展本体与扩展数据，删除需重装。", impact: "对应扩展失效，需重新安装。" },
  { app: "chrome", component: "IndexedDB", type: "user-data", risk: "REVIEW", rec: "review", sub: "/indexeddb",
    desc: "网站 IndexedDB 数据", reason: "包含网站本地数据库，可能有未同步数据。", impact: "个别网站数据丢失，需重新登录。" },
  { app: "chrome", component: "Local Storage", type: "user-data", risk: "REVIEW", rec: "review", sub: "/local storage",
    desc: "网站 LocalStorage", reason: "包含网站本地存储。", impact: "网站设置与登录态可能丢失。" },

  { app: "edge", component: "Cache", type: "cache", risk: "SAFE", rec: "delete", sub: "default/cache",
    desc: "网页缓存", reason: "可重新生成的网页缓存。", impact: "重新下载缓存。" },
  { app: "edge", component: "GPUCache / Code Cache", type: "cache", risk: "SAFE", rec: "delete", sub: "/gpucache",
    desc: "渲染/代码缓存", reason: "可重新生成。", impact: "重新生成。" },
  { app: "edge", component: "History / Cookies", type: "user-data", risk: "REVIEW", rec: "review", sub: "default/history",
    desc: "历史/Cookie 数据", reason: "包含浏览历史与登录态。", impact: "历史丢失或需要重新登录。" },
  { app: "edge", component: "Login Data", type: "configuration", risk: "PROTECTED", rec: "keep", sub: "login data",
    desc: "保存的账户密码", reason: "包含保存的登录凭据。", impact: "删除将丢失保存的密码。" },
  { app: "edge", component: "Local Storage", type: "user-data", risk: "REVIEW", rec: "review", sub: "/local storage",
    desc: "网站本地存储", reason: "网站本地数据。", impact: "网站设置可能丢失。" },

  { app: "firefox", component: "cache2", type: "cache", risk: "SAFE", rec: "delete", sub: "/cache2",
    desc: "网页缓存", reason: "可重新生成的网页缓存。", impact: "重新下载缓存。" },
  { app: "firefox", component: "startupCache", type: "cache", risk: "SAFE", rec: "delete", sub: "/startupcache",
    desc: "启动缓存", reason: "可重新生成。", impact: "启动稍慢一次。" },
  { app: "firefox", component: "crashreports", type: "runtime", risk: "SAFE", rec: "delete", sub: "/crashreports",
    desc: "崩溃报告", reason: "崩溃报告缓存。", impact: "仅丢失历史崩溃报告。" },
  { app: "firefox", component: "bookmarkbackups", type: "user-data", risk: "REVIEW", rec: "review", sub: "/bookmarkbackups",
    desc: "书签自动备份", reason: "包含书签备份数据。", impact: "删除将失去书签恢复点。" },
  { app: "firefox", component: "profiles.ini", type: "configuration", risk: "PROTECTED", rec: "keep", sub: "/profiles.ini",
    desc: "配置文件", reason: "包含 Firefox 配置。", impact: "删除将破坏 Firefox 安装。" },

  // 微信 / QQ（PLAN §13 类真实场景）
  // 注意：Documents\Tencent Files 是 QQ 的目录结构（<QQ号> 子目录 + All Users），
  // 微信 4.0 的数据目录是 xwechat_files（常被用户迁移到其他盘）。
  { app: "tencent", component: "QQ 聊天文件存储 (Tencent Files)", type: "user-data", risk: "REVIEW", rec: "review", sub: "tencent files",
    desc: "QQ 收发的文件/图片/视频存储", reason: "包含 QQ 聊天中收到的文件（Image 目录通常占大头），删除会永久丢失；微信数据在 xwechat_files，与此目录无关。", impact: "对应聊天文件丢失，无法恢复。", migration: "可在 QQ 设置→文件管理 中更改存储位置到其他盘（旧文件不会自动搬移）。" },
  { app: "tencent", component: "微信 4.0 数据 (xwechat_files)", type: "user-data", risk: "REVIEW", rec: "review", sub: "/xwechat_files",
    desc: "微信聊天文件与数据库存储", reason: "包含聊天记录数据库（db_storage）与消息资源；通常已迁移到其他盘。", impact: "删除=聊天记录与文件永久丢失。", migration: "微信 4.0 在「设置→通用→存储空间」可查看/修改存储位置。" },
  { app: "tencent", component: "微信/QQ 通信数据", type: "user-data", risk: "REVIEW", rec: "review", sub: "/appdata/roaming/tencent",
    desc: "微信/QQ 配置与数据", reason: "包含账号配置、聊天数据库等，不能整体删除。", impact: "重装/重新登录后才可恢复；聊天记录可能丢失。" },
  { app: "tencent", component: "QQ/微信缓存", type: "cache", risk: "REVIEW", rec: "review", sub: "/appdata/local/tencent",
    desc: "Tencent 本地数据", reason: "混合内容（缓存+数据），按需确认。", impact: "可能影响软件运行状态。" },

  // NVIDIA
  { app: "nvidia", component: "GPU 着色器缓存 (DXCache/GLCache/NV_Cache)", type: "cache", risk: "SAFE", rec: "delete", sub: "/dxcache",
    desc: "DirectX 着色器缓存", reason: "GPU 着色器编译缓存，可重新生成。", impact: "游戏首次运行需重新编译着色器（卡顿一次）。" },
  { app: "nvidia", component: "GPU 着色器缓存 (DXCache/GLCache/NV_Cache)", type: "cache", risk: "SAFE", rec: "delete", sub: "/glcache",
    desc: "OpenGL 着色器缓存", reason: "可重新生成。", impact: "重新生成。" },
  { app: "nvidia", component: "GPU 着色器缓存 (DXCache/GLCache/NV_Cache)", type: "cache", risk: "SAFE", rec: "delete", sub: "/nv_cache",
    desc: "NVIDIA 着色器缓存", reason: "可重新生成。", impact: "重新生成。" },
  { app: "nvidia", component: "NVIDIA 数据目录", type: "user-data", risk: "REVIEW", rec: "review", sub: "",
    desc: "NVIDIA 应用数据", reason: "除着色器缓存外无法确认其余内容，按需确认。", impact: "可能影响 NVIDIA App/驱动相关功能。" },

  // WSL（PLAN §6 MOVE）
  { app: "wsl", component: "WSL 分发版数据", type: "runtime", risk: "REVIEW", rec: "move", sub: "",
    desc: "WSL 发行版文件系统", reason: "包含 Linux 子系统全部数据。", impact: "整体删除 = 丢失该系统数据。", migration: "可用 wsl --export/--import 迁移到其他盘。" },

  // 开发缓存（PLAN §11）
  // npm：严格区分"缓存"与"全局安装目录"（后者是用户安装的全局 CLI，不能标 SAFE）
  { app: "npm", component: "npm 缓存", type: "cache", risk: "SAFE", rec: "delete", sub: "/appdata/local/npm-cache",
    desc: "npm 下载缓存", reason: "npm 包 tarball 缓存，可重新下载。", impact: "后续安装依赖时重新下载。", migration: "npm config set cache D:\\cache\\npm 可迁移。" },
  { app: "npm", component: "npm 缓存 (_cacache)", type: "cache", risk: "SAFE", rec: "delete", sub: "/_cacache",
    desc: "npm 内容寻址缓存", reason: "可重新下载的包缓存。", impact: "后续安装依赖时重新下载。", migration: "npm config set cache 可迁移。" },
  { app: "npm", component: "npx 缓存 (_npx)", type: "cache", risk: "SAFE", rec: "delete", sub: "/_npx",
    desc: "npx 临时执行缓存", reason: "npx 一次性执行缓存，可重新下载。", impact: "重新下载。" },
  { app: "npm", component: "npm 全局安装目录", type: "development", risk: "REVIEW", rec: "review", sub: "/appdata/roaming/npm",
    desc: "npm 全局包（npm install -g 安装的位置）", reason: "包含用户安装的全局 CLI 工具，删除会使其失效。", impact: "全局命令失效，需重新 npm install -g。" },
  { app: "npm", component: "npm 全局安装目录", type: "development", risk: "REVIEW", rec: "review", sub: "/appdata/local/npm",
    desc: "npm 全局包（本地布局）", reason: "包含全局安装的包与辅助文件。", impact: "全局命令失效，需重新安装。" },
  { app: "npm", component: "npm 用户目录", type: "user-data", risk: "REVIEW", rec: "review", sub: "/.npm",
    desc: "npm 用户目录", reason: "混合内容（缓存/日志/配置），按需确认。", impact: "可能影响 npm 配置与登录态。", migration: "仅缓存部分（_cacache/_npx）可安全清理。" },
  // pnpm
  { app: "pnpm", component: "pnpm store", type: "cache", risk: "SAFE", rec: "delete", sub: "/pnpm-store",
    desc: "pnpm 内容寻址存储", reason: "pnpm 包缓存，可由 pnpm store prune 后重新下载。", impact: "后续安装依赖时重新下载。", migration: "pnpm config set store-dir D:\\cache\\pnpm 可迁移。" },
  { app: "pnpm", component: "pnpm store", type: "cache", risk: "SAFE", rec: "delete", sub: "/store",
    desc: "pnpm 内容寻址存储", reason: "pnpm 包缓存，可重新下载。", impact: "重新下载。", migration: "pnpm config set store-dir 可迁移。" },
  { app: "pnpm", component: "pnpm 全局安装目录", type: "development", risk: "REVIEW", rec: "review", sub: "/appdata/local/pnpm",
    desc: "pnpm 全局安装目录", reason: "包含全局安装的 CLI 与配置。", impact: "全局命令失效，需重新安装。" },
  { app: "yarn", component: "yarn 缓存", type: "cache", risk: "SAFE", rec: "delete", sub: "/cache",
    desc: "Yarn 下载缓存", reason: "yarn 包缓存。", impact: "重新下载。", migration: "yarn config set cache-folder D:\\cache\\yarn 可迁移。" },
  { app: "pip", component: "pip 缓存", type: "cache", risk: "SAFE", rec: "delete", sub: "/pip/cache",
    desc: "pip 下载缓存", reason: "wheel 缓存，可重新下载。", impact: "重新下载。", migration: "设置 PIP_CACHE_DIR 可迁移。" },
  { app: "pip", component: "pip 缓存", type: "cache", risk: "SAFE", rec: "delete", sub: "/.cache/pip",
    desc: "pip 下载缓存（~/ .cache/pip）", reason: "wheel 缓存，可重新下载。", impact: "重新下载。", migration: "设置 PIP_CACHE_DIR 可迁移。" },
  { app: "uv", component: "uv 缓存", type: "cache", risk: "SAFE", rec: "delete", sub: "/uv/cache",
    desc: "uv 下载缓存", reason: "uv 包缓存，可重新下载。", impact: "重新下载。", migration: "设置 UV_CACHE_DIR 可迁移。" },
  { app: "uv", component: "uv 缓存", type: "cache", risk: "SAFE", rec: "delete", sub: "/.cache/uv",
    desc: "uv 下载缓存（~/.cache/uv）", reason: "uv 包缓存，可重新下载。", impact: "重新下载。", migration: "设置 UV_CACHE_DIR 可迁移。" },
  { app: "cargo", component: "Cargo registry 缓存", type: "cache", risk: "SAFE", rec: "delete", sub: "/registry",
    desc: "Cargo 依赖缓存", reason: "registry 缓存可重新下载。", impact: "重新下载依赖。", migration: "设置 CARGO_HOME 可迁移。" },
  { app: "cargo", component: "Cargo 构建缓存", type: "cache", risk: "SAFE", rec: "delete", sub: "/target",
    desc: "Cargo 构建产物", reason: "编译中间产物，可重新编译。", impact: "项目需要重新编译（较慢）。" },
  { app: "cargo", component: "cargo 工具", type: "development", risk: "REVIEW", rec: "review", sub: "/bin",
    desc: "已安装的 cargo 工具", reason: "包含 cargo-edit 等用户安装工具。", impact: "对应工具失效需重装。" },
  { app: "rustup", component: "工具链", type: "development", risk: "REVIEW", rec: "review", sub: "",
    desc: "Rust 工具链（rustc/clippy 等）", reason: "包含已安装的编译器工具链。", impact: "对应工具链失效，需 rustup 重装。" },
  { app: "gradle", component: "caches", type: "cache", risk: "SAFE", rec: "delete", sub: "/caches",
    desc: "Gradle 构建缓存", reason: "依赖与构建缓存，可重新下载。", impact: "重新下载/重新构建。", migration: "设置 GRADLE_USER_HOME 可迁移。" },
  { app: "gradle", component: "wrapper/daemon", type: "runtime", risk: "REVIEW", rec: "review", sub: "/wrapper",
    desc: "Gradle Wrapper 发行版", reason: "包含各项目使用的 Gradle 版本。", impact: "重新下载对应版本。" },
  { app: "maven", component: "repository", type: "cache", risk: "SAFE", rec: "delete", sub: "/repository",
    desc: "Maven 本地仓库", reason: "依赖 jar 缓存，可重新下载。", impact: "重新下载依赖。", migration: "settings.xml 的 localRepository 可迁移。" },
  { app: "nuget", component: "packages", type: "cache", risk: "SAFE", rec: "delete", sub: "/packages",
    desc: "NuGet 包缓存", reason: "包缓存，可重新还原。", impact: "重新还原包。", migration: "设置 NUGET_PACKAGES 可迁移。" },
  { app: "go", component: "Go 模块缓存", type: "cache", risk: "SAFE", rec: "delete", sub: "/pkg/mod",
    desc: "Go module 缓存", reason: "模块下载缓存，可重新下载。", impact: "重新下载模块。", migration: "设置 GOMODCACHE 可迁移。" },
  { app: "conda", component: "pkgs 缓存", type: "cache", risk: "SAFE", rec: "delete", sub: "/pkgs",
    desc: "conda 包缓存", reason: "conda 包 tarball 缓存，可用 conda clean 清理。", impact: "重新下载。" },
  { app: "conda", component: "环境目录", type: "development", risk: "REVIEW", rec: "review", sub: "/envs",
    desc: "conda 环境", reason: "包含用户创建的 Python 环境。", impact: "对应环境丢失，需重建并重装依赖。" },
  { app: "docker", component: "Docker 数据目录", type: "runtime", risk: "REVIEW", rec: "move", sub: "",
    desc: "Docker Desktop 数据（镜像/容器/卷）", reason: "包含镜像与容器数据；应使用 docker 命令管理而非直接删目录。", impact: "直接删目录会损坏 Docker。", migration: "Docker Desktop → Settings → Resources 可迁移到其他盘。" },
  { app: "android-sdk", component: "SDK 组件", type: "development", risk: "REVIEW", rec: "move", sub: "",
    desc: "Android SDK 组件", reason: "构建工具链，删除后项目无法构建。", impact: "构建失败，需重新下载组件。", migration: "Android Studio → SDK Manager 可改动 SDK 位置。" },
  { app: "jetbrains", component: "caches", type: "cache", risk: "SAFE", rec: "delete", sub: "/caches",
    desc: "IDE 缓存", reason: "索引与缓存，可重建。", impact: "重新索引（大项目较慢）。" },
  { app: "jetbrains", component: "log", type: "logs", risk: "SAFE", rec: "delete", sub: "/log",
    desc: "IDE 日志", reason: "运行日志。", impact: "仅丢失历史日志。" },
  { app: "jetbrains", component: "LocalHistory", type: "runtime", risk: "REVIEW", rec: "review", sub: "/localhistory",
    desc: "本地历史记录", reason: "包含文件本地修改历史。", impact: "删除后无法回滚本地历史。" },
  { app: "jetbrains", component: "配置目录", type: "configuration", risk: "PROTECTED", rec: "keep", sub: "/options",
    desc: "IDE 配置", reason: "用户设置与插件配置。", impact: "删除将丢失配置。" },
  { app: "wsl", component: "WSL 分发版数据", type: "runtime", risk: "REVIEW", rec: "move", sub: "",
    desc: "WSL 发行版文件系统", reason: "包含 Linux 子系统全部数据。", impact: "整体删除 = 丢失该系统数据。", migration: "可用 wsl --export/--import 迁移到其他盘。" },

  // AI 模型（PLAN §6 MOVE）
  { app: "ollama", component: "模型目录", type: "model", risk: "MOVE", rec: "move", sub: "/models",
    desc: "本地大模型权重", reason: "占用巨大但可重新下载/整体拷贝迁移。", impact: "删除后需重新下载（数 GB~数十 GB）；可整体拷贝迁移。", migration: "设置 OLLAMA_MODELS 可迁移到 D 盘。" },
  { app: "huggingface", component: "模型/数据集缓存", type: "model", risk: "MOVE", rec: "move", sub: "",
    desc: "Hugging Face 模型与数据集缓存", reason: "可重新下载；体积通常巨大。", impact: "删除后需重新下载。", migration: "设置 HF_HOME 可迁移到 D 盘。" },
  { app: "torch", component: "PyTorch 权重缓存", type: "model", risk: "MOVE", rec: "move", sub: "",
    desc: "PyTorch Hub 权重缓存", reason: "预训练权重可重新下载。", impact: "删除后需重新下载。", migration: "设置 TORCH_HOME 可迁移。" },

  // 未识别应用的通用组件名（保守：仅对"未识别应用"的路径生效）
  { component: "Temp 目录", type: "temporary", risk: "SAFE", rec: "delete", sub: "/temp", allApps: true,
    desc: "临时文件", reason: "临时文件，可安全清理。", impact: "自动重建；正在被占用的文件会跳过。" },
  { component: "Cache", type: "cache", risk: "REVIEW", rec: "review", sub: "/cache",
    desc: "缓存目录", reason: "名称像缓存，但无法确认具体软件与内容，按需确认处理。", impact: "可能影响对应应用。" },
  { component: "logs", type: "logs", risk: "REVIEW", rec: "review", sub: "/logs",
    desc: "日志目录", reason: "运行日志；无法确认归属应用时按需确认。", impact: "仅丢失历史日志。" },
];

// ─────────────────────────────────────────────────────────────────────────────
// 3. 全局保护模式（PROTECTED；匹配任意路径，先于组件规则判定）
// ─────────────────────────────────────────────────────────────────────────────
export const PROTECTED_PATTERNS = [
  { pattern: "/windows/system32", component: "System32", desc: "Windows 系统组件", reason: "删除可能导致系统损坏。" },
  { pattern: "/windows/winsxs", component: "WinSxS", desc: "Windows 组件存储", reason: "包含系统组件维护文件；应使用官方磁盘清理机制，而不是直接删除目录。" },
  { pattern: "/windows/boot", component: "Boot", desc: "Windows 启动文件", reason: "删除将导致无法启动。" },
  { pattern: "/windows/recovery", component: "Recovery", desc: "Windows 恢复环境", reason: "删除将失去系统恢复能力。" },
  { pattern: "/windows/servicing", component: "Servicing", desc: "系统服务组件", reason: "系统更新依赖。" },
  { pattern: "/windows/installer", component: "Installer 缓存", desc: "Windows 安装器缓存", reason: "删除可能影响程序卸载与更新。" },
  { pattern: "/windows/assembly", component: "Assembly", desc: ".NET 全局程序集缓存", reason: "系统组件存储。" },
  { pattern: "/system volume information", component: "System Volume Information", desc: "系统还原/卷影数据", reason: "系统特权目录，删除会导致还原点失效。" },
  { pattern: "/$recycle.bin", component: "回收站", desc: "回收站", reason: "回收站内的文件仍可能是用户需要的，属于用户决定权。" },
  { pattern: "/pagefile.sys", component: "pagefile.sys", desc: "虚拟内存页面文件", reason: "系统虚拟内存；应按系统设置调整而非删除。" },
  { pattern: "/hiberfil.sys", component: "hiberfil.sys", desc: "休眠文件", reason: "休眠功能数据；如需释放空间应使用 powercfg /h off（管理员）。" },
  { pattern: "/swapfile.sys", component: "swapfile.sys", desc: "UWP 交换文件", reason: "由系统管理。" },
].map((r) => ({ ...r, matched: (n) => n.includes(r.pattern) }));

// ─────────────────────────────────────────────────────────────────────────────
// 4. 解析函数
// ─────────────────────────────────────────────────────────────────────────────

/**
 * marker 匹配：支持三种锚定
 *  1) 盘根锚定：rest 直接以 marker 开头（/windows、/program files…）
 *  2) 用户主目录锚定：/users/<任意用户名>/<marker>（/.codex、/appdata/...、/documents/...、/.cache/...）
 *  3) 精确相等
 */
function markerMatch(rest, marker) {
  if (rest === marker || rest.startsWith(marker + "/")) return true;
  const m = /^\/users\/[^/]+(.*)$/.exec(rest);
  if (m) {
    const tail = m[1];
    if (tail === marker || tail.startsWith(marker + "/")) return true;
  }
  return false;
}

/**
 * 解析应用归属。返回 { key, name, category, root, matched } 或 null。
 * root: 命中的 marker（含盘符的完整规范化前缀）；matched: 命中的 marker。
 */
export function resolveApplication(npath) {
  if (!npath) return null;
  const drive = npath.match(/^[a-z]:/)?.[0] ?? "";
  const rest = npath.slice(drive.length); // "/windows/..." 或 "/users/..."
  // marker 按长度降序，最长匹配优先（避免 /code 命中 /codeword 这类问题）
  const candidates = [];
  for (const app of APP_TABLE) {
    for (const marker of app.markers) {
      if (markerMatch(rest, marker)) {
        candidates.push({ app, marker });
      }
    }
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.marker.length - a.marker.length);
  const c = candidates[0];
  return {
    key: c.app.key,
    name: c.app.name,
    category: c.app.category,
    root: drive + c.marker,
    matched: c.marker,
  };
}

/**
 * 用户根目录（Users/<name>）下第一层子目录语义。
 * 返回 { app, component, type, risk, rec, desc, reason, impact, sub, isRoot } 或 null。
 */
export function resolveUserSubdir(npath) {
  const seg = pathSegments(npath);
  const ui = seg.indexOf("users");
  if (ui < 0 || seg.length < ui + 3) return null;
  const sub = seg[ui + 2];
  for (const s of USER_SUBDIR_SEMANTICS) {
    if (s.sub === sub) {
      return { ...s, isRoot: seg.length === ui + 3 };
    }
  }
  return null;
}

/**
 * 系统关键文件/目录判定（任意路径）。
 * 返回 { component, desc, reason } 或 null。
 */
export function resolveProtected(npath) {
  for (const p of PROTECTED_PATTERNS) {
    if (p.matched(npath)) return p;
  }
  return null;
}

/**
 * 匹配组件规则。
 * appKey: 已解析的应用 key（可能为 null）；npath: 规范化路径。
 * 返回规则对象或 null。
 */
export function matchComponentRule(appKey, npath) {
  for (const rule of COMPONENT_RULES) {
    if (rule.app && rule.app !== appKey) continue;
    if (!rule.app && !rule.allApps && appKey) continue; // 无 app 限定的保守规则：仅对未识别应用生效
    if (rule.sub && !npath.includes(rule.sub)) continue;
    return rule;
  }
  return null;
}