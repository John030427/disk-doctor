// 卷容量统计：优先 fs.statfs（Node ≥18.15），失败时回退 PowerShell。
import { statfs } from "node:fs/promises";

/**
 * 获取卷容量信息。root 如 "C:\\"
 * @returns {{ total:number, free:number, used:number, available:number }}
 */
export async function getVolumeCapacity(root = "C:\\") {
  try {
    const st = await statfs(root);
    const bsize = st.bsize || 4096;
    const total = st.blocks * bsize;
    // Windows 上 bavail 与 bfree 通常一致
    const free = (st.bavail > 0 ? st.bavail : st.bfree) * bsize;
    return { total, free, used: Math.max(0, total - free), available: free };
  } catch {
    // 回退：PowerShell Get-PSDrive
    try {
      const drive = root.replace(/[:\\/]+$/, "").toUpperCase();
      const spawn = await import("node:child_process");
      const out = await new Promise((resolve) => {
        spawn.exec(
          `powershell -NoProfile -Command "Get-PSDrive ${drive} | Select-Object @{n='U';e={$_.Used}},@{n='F';e={$_.Free}} | ConvertTo-Json -Compress"`,
          { windowsHide: true, timeout: 20000 },
          (err, stdout) => resolve(err ? null : stdout),
        );
      });
      if (out) {
        const j = JSON.parse(out.trim());
        if (j && typeof j.U === "number" && typeof j.F === "number") {
          const used = j.U;
          const free = j.F;
          return { total: used + free, free, used, available: free };
        }
      }
    } catch {
      /* ignore */
    }
    return { total: 0, free: 0, used: 0, available: 0 };
  }
}