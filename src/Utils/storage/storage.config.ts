// Resolve the storage directory using the operating system's path rules.
import path from 'node:path';

// Read a numeric setting from the environment, using its default only when unset.
function integer(name: string, fallback: number, min: number, max: number): number {
  const value = Number(process.env[name] ?? fallback);
  // Reject unsafe integers, fractional values, and values outside the inclusive range.
  if (!Number.isSafeInteger(value) || value < min || value > max)
    throw new Error(`Invalid ${name}`);
  return value;
}
// Build the storage settings and upload limits from the current environment.
export function storageConfig() {
  // Default to the local /media endpoint on the application port.
  const base = new URL(
    process.env.STORAGE_PUBLIC_URL ?? `http://localhost:${process.env.PORT ?? 4000}/media`,
  );
  // Require HTTP(S) and the exact /media path, with no credentials, query, or fragment.
  if (
    !['http:', 'https:'].includes(base.protocol) ||
    base.username ||
    base.password ||
    base.search ||
    base.hash ||
    base.pathname !== '/media'
  ) {
    throw new Error('STORAGE_PUBLIC_URL must be an HTTP(S) URL ending in /media');
  }
  return {
    // Resolve the local directory and normalize the URL for appending image keys.
    root: path.resolve(process.env.STORAGE_ROOT ?? 'storage'),
    publicUrl: base.href.replace(/\/$/, ''),
    // Limit total pixels, each side's length, and the memory needed for decoded pixels.
    maxPixels: integer('UPLOAD_MAX_PIXELS', 20000000, 1, 40000000),
    maxDimension: integer('UPLOAD_MAX_DIMENSION', 8192, 1, 16384),
    maxDecodedBytes: integer('UPLOAD_MAX_DECODED_BYTES', 160000000, 1, 320000000),
    // Cap simultaneous uploads per process and the time allowed to receive each one.
    concurrency: integer('UPLOAD_CONCURRENCY', 4, 1, 16),
    timeoutMs: integer('UPLOAD_TIMEOUT_MS', 60000, 1000, 120000),
    // Convert the cleanup retention period from hours to milliseconds.
    retentionMs: integer('UPLOAD_RETENTION_HOURS', 24, 1, 720) * 3600000,
  };
}
