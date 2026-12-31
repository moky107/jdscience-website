// Store large objects in R2 while retaining the Supabase database and Auth.
export const FILE_LIMIT = 1_000_000_000;
export const DATABASE_LIMIT = 500_000_000;
export function cloudFirst(env = process.env) {
  return env.VERCEL_ENV === 'production' || env.JD_RESOURCE_STORAGE === 'r2';
}
export function quotaLevel(percent) {
  return percent >= 90 ? 'critical' : percent >= 85 ? 'redirect' : percent >= 70 ? 'warning' : 'normal';
}
export function storageUsage(raw) {
  if (!raw || raw.file_bytes == null || raw.database_bytes == null) throw Error('Storage usage unavailable');
  const files = Number(raw.file_bytes), database = Number(raw.database_bytes);
  if (![files, database].every(n => Number.isFinite(n) && n >= 0)) throw Error('Invalid usage');
  const metric = (bytes, limit) => ({ bytes, limit, percent: Math.round(bytes / limit * 1000) / 10, level: quotaLevel(bytes / limit * 100) });
  return { files: metric(files, FILE_LIMIT), database: metric(database, DATABASE_LIMIT), fileCount: Number(raw.file_count) || 0 };
}
