// Combine filesystem checks with database lookups to identify unused uploads.
import * as fs from 'node:fs/promises';
import { localStorage, removeStage, safePath, keyPattern } from './local.storage';
import { storageConfig } from './storage.config';
import { storageService } from './storage.service';

// Track staging paths and image keys currently in use by this process.
export const activeUploads = new Set<string>();
// Prevent overlapping cleanup runs within this process.
let running = false;
// Remove old staging directories and finalized images that have no database references.
export async function reconcileUploads() {
  if (running) return;
  running = true;
  // Use a single retention cutoff for the entire scan.
  const cutoff = Date.now() - storageConfig().retentionMs;
  try {
    // Walk each storage directory using validated paths.
    const walk = async (relative: string): Promise<void> => {
      const directory = await safePath(relative);
      const entries = await fs
        .readdir(directory, { withFileTypes: true })
        .catch((error: NodeJS.ErrnoException) => {
          // A module directory may be absent before its first upload.
          if (error.code === 'ENOENT') return [];
          throw error;
        });
      // Skip symbolic links and entries still in use by an upload.
      for (const entry of entries) {
        const key = `${relative}/${entry.name}`;
        if (entry.isSymbolicLink() || activeUploads.has(key)) continue;
        const stat = await fs.lstat(await safePath(key));
        // Remove only expired staging directories with generated names. Recurse into module folders.
        if (relative === 'staging') {
          if (entry.isDirectory() && /^[a-f0-9-]{36}$/.test(entry.name) && stat.mtimeMs < cutoff)
            await removeStage(key);
        } else if (entry.isDirectory()) await walk(key);
        else if (key.endsWith('.webp.json') && stat.mtimeMs < cutoff) {
          // Strip the JSON suffix and check the image key itself before reading metadata.
          const fileKey = key.slice(0, -5);
          if (!keyPattern.test(fileKey) || activeUploads.has(fileKey)) continue;
          const metadata = await localStorage.readMetadata(fileKey);
          // Database errors abort cleanup; uncertainty must never delete files.
          if (!(await storageService.referenced(metadata))) await localStorage.remove(fileKey);
        }
      }
    };
    // Restrict the scan to staging and the supported image modules.
    for (const directory of ['staging', 'users', 'products', 'categories', 'banners']) await walk(directory);
  } finally {
    // Allow another scan even if directory traversal failed.
    running = false;
  }
}

// Start periodic cleanup and return a function that cancels future runs.
export function startUploadCleanup() {
  // Log failures so the next scheduled run can retry.
  const run = () => {
    void reconcileUploads().catch(() => console.error('Upload reconciliation failed; will retry'));
  };
  // Run immediately and then hourly without keeping Node alive solely for cleanup.
  run();
  const timer = setInterval(run, 3600000);
  timer.unref();
  return () => clearInterval(timer);
}
