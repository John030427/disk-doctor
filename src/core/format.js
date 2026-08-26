// 大小格式化工具（参考 disk-space-analyzer-skill format_size，MIT）

export function formatSize(bytes) {
  if (bytes === null || bytes === undefined || Number.isNaN(bytes)) return "0 B";
  let value = Math.abs(bytes);
  for (const unit of ["B", "KB", "MB", "GB", "TB"]) {
    if (value < 1024 || unit === "TB") {
      return `${(value * Math.sign(bytes)).toFixed(unit === "B" ? 0 : 1)} ${unit}`;
    }
    value /= 1024;
  }
}

export function parseSizeInput(text) {
  // "1.5 GB" / "512MB" / "200" → bytes；失败返回 null
  const m = String(text ?? "").trim().match(/^([\d.]+)\s*(B|KB|MB|GB|TB)?$/i);
  if (!m) return null;
  const n = parseFloat(m[1]);
  if (!Number.isFinite(n) || n < 0) return null;
  const units = { B: 1, KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3, TB: 1024 ** 4 };
  return Math.round(n * (units[(m[2] || "B").toUpperCase()] ?? 1));
}
