<p align="center">
  <img src="https://img.shields.io/badge/DSH-Plugin-blue" alt="DSH Plugin">
  <img src="https://img.shields.io/badge/license-MIT-green" alt="MIT">
  <img src="https://img.shields.io/badge/%E5%88%A0%E9%99%A4-%E7%A6%81%E7%94%A8-red" alt="DELETE disabled">
</p>

# disk-doctor 🔭

**DeepSeek Harness（DSH）的 C 盘扫描与空间分析插件** —— 扫描磁盘、识别每个大目录/大文件**属于哪个软件、是什么组件、能否删除**，并**对比上次扫描告诉你这几天多了什么**。

> 第一版是纯只读体检：`SCAN ✅ ANALYZE ✅ CLASSIFY ✅ EXPLAIN ✅ DELETE ❌ MOVE ❌`
> **绝不自动删除任何文件。** 未知目录一律"需确认"，系统目录一律"不能删除"。

---

## 它解决什么问题

你问 DSH："**帮我扫描一下 C 盘**"，它会回答这样的报告：

```
C盘
总容量：512 GB
已使用：438 GB
剩余：74 GB

主要空间占用：
Cursor      26.4 GB
Docker      35.2 GB
Windows     82.7 GB
微信 / QQ   15.7 GB

🟢 可以安全清理：Cursor Cache 8.2 GB、npm 缓存 6.1 GB …（预计 25 GB）
🟡 需要确认：Cursor workspaceStorage 12.7 GB、Downloads …
🔵 建议迁移：Hugging Face 18.7 GB、Docker 35.2 GB
🔴 系统保护：Windows / System32 / WinSxS（不会建议删除）

📈 较上次扫描的变化：
  🆕 新增的大文件：xxx.dmp 12.0 GB（Windows）
  🧹 已清理：QQ 聊天文件存储 -11.4 GB
```

每个条目回答五个问题：**①这是谁的 ②这是什么 ③占多少 ④能不能删 ⑤删了会怎样**。

## 核心特性

- **软件归属识别（Application Resolver）**：`AppData\Roaming\Cursor` → Cursor；`~/.codex` → Codex；`~/.cache/huggingface` → Hugging Face……内置 40+ 应用知识库（浏览器 / 开发环境 / AI Agent / 常用软件 / 系统）
- **组件级识别（Component Resolver）**：不把整个 Cursor 目录叫"缓存"——`Cache` 与 `workspaceStorage` 分开标记；AI Agent 目录（.codex/.claude/.cursor）按子目录细分（会话/缓存/凭据绝不混淆）
- **四级风险分类**：🟢 SAFE（可再生成）/ 🟡 REVIEW（不确定即保守）/ 🔵 MOVE（适合迁移，附迁移方法）/ 🔴 PROTECTED（系统关键目录）
- **📈 扫描历史对比**：每次扫描自动保存快照（保留 8 次，重启不丢），自动报告"较上次"**新增的大文件 / 新增目录 / 增长最多 / 已清理**——回答"这周比上周多了什么"
- **DSH 面板 UI**：侧边栏"磁盘医生"按钮 → 容量 / 一键扫描 / 风险汇总 / 主要占用 / 较上次变化；`disk_doctor` 工具调用卡片自动渲染报告摘要
- **高速扫描**：优先调用 **WizTree**（NTFS MFT 直读，199GB 全盘约 10 秒），不可用时自动回退内置并行遍历（借鉴 czkawka 架构）
- **HTTP API**：`GET /api/disk-doctor/status`、`POST /api/disk-doctor/scan`（供面板与自动化使用）
- **CLI 独立可用**：不装进 DSH 也能 `node src/cli/main.js scan`

## 安装（DSH web profile）

```bash
cd <dsh 安装根目录>
dsh plugin --profile web add file:<本仓库克隆路径>
```

然后把下面一行加入 `$DSH_HOME/profiles/web/cordis.patch.yml`（disk-doctor 未发布 npm，暂需手动 patch）：

```yaml
- insert:
    - id: disk-doctor
      name: 'disk-doctor'
```

重启 `dsh web`，侧边栏底部出现「🧭 磁盘医生」即成功。

> 首次扫描会自动下载 WizTree 便携版（~2MB 免费软件）到 `~/.wiztree/` 用于加速；不希望下载可在扫描选项中禁用（自动回退内置遍历）。

## 使用

| 方式 | 操作 |
|---|---|
| 对话 | 对 DSH 说"扫描一下 C 盘"，模型会调用 `disk_doctor` 工具并给出完整报告 |
| 面板 | 侧边栏「磁盘医生」→ 开始扫描 → 容量 / 风险汇总 / 较上次变化 |
| CLI | `node src/cli/main.js scan`（加 `--json out.json` 导出、`entry <path>` 调试单路径分类） |

## 架构

```
扫描（WizTree MFT 直读 / 内置并行遍历兜底）
   ↓ 目录/文件聚合（Top 100 目录 + Top 200 大文件）
Application Resolver   路径 → 属于哪个软件
   ↓
Component Resolver     软件目录 → 哪个组件（Cache / 会话 / 模型…）
   ↓
Safety Classifier      静态规则 → 🟢/🟡/🔵/🔴 + 五问解释
   ↓
Snapshot & Diff        与上次快照对比 → 新增/增长/清理
   ↓
报告（Markdown + 工具卡片 + 侧边栏面板）
```

LLM 不是第一判断层——先静态规则，后路径规则，再软件规则，再文件特征；解释生成可由 LLM 辅助但判定永远来自规则库。

## 目录结构

```
disk-doctor/
├── src/
│   ├── core/        # 引擎：scanner / wiztree / walker / rules / resolver / classifier / analyze / diff / snapshot / report
│   ├── host/        # DSH host 插件：disk_doctor 工具 + /api/disk-doctor 路由
│   ├── client/      # DSH client 插件：侧边栏面板 + 工具卡片（浏览器 CJS bundle）
│   └── cli/         # 独立命令行入口
├── github-research/ # REFERENCES.md —— 参考项目与许可证合规记录
├── README.md
└── LICENSE          # MIT
```

## 安全与隐私

- 第一版 **DELETE = false / MOVE = false**：任何删除都需要你人工确认后自行执行
- 扫描数据仅保存在本机（`$DSH_HOME/storages/disk-doctor-snapshots.json`），不上传任何服务器
- WizTree 为外部免费软件（个人使用免费），以"自动下载便携版"方式使用，与多个开源 Agent 磁盘分析项目做法一致

## 参考与致谢

开发前调研了 GitHub 上的同类项目，详见 [github-research/REFERENCES.md](github-research/REFERENCES.md)：

- [windows-cleaner-cli](https://github.com/guhcostan/windows-cleaner-cli)（MIT）—— 分类模型与扫描器接口设计
- [disk-space-analyzer-skill](https://github.com/WhiteMinds/disk-space-analyzer-skill)（MIT）—— WizTree 集成方案与规则结构
- [czkawka](https://github.com/qarmin/czkawka)（MIT core）—— 并行目录遍历架构
- [Winapp2](https://github.com/MoscaDotTo/Winapp2)（CC BY-SA 4.0）—— 仅设计参考，未复制内容

## License

MIT
