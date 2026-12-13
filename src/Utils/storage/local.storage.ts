// Use Node's filesystem and path utilities to implement the storage interface.
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import { constants } from 'node:fs';
import { storageConfig } from './storage.config';
import type { FileStorage, StoredFile } from './storage.types';

// Restrict image keys to supported module folders, owner IDs, and UUID-style WebP names.
export const keyPattern =
  /^(users\/[a-f0-9]{24}\/avatar|products\/[a-f0-9]{24}\/images|categories\/[a-f0-9]{24}\/image|banners\/[a-f0-9]{24}\/image)\/[a-f0-9-]{36}\.webp$/;

// The storage directory must be writable only by the application OS account.
// Check every existing ancestor, including junctions on Windows, before access.
export async function safePath(relative: string, createParents = false): Promise<string> {
  const root = storageConfig().root;
  // Reject empty segments, unsupported characters, and the special paths . and ..
  if (
    relative
      .split('/')
      .some((part) => !/^[a-zA-Z0-9._-]+$/.test(part) || part === '.' || part === '..')
  )
    throw new Error('Invalid storage key');
  // Require the resolved target to lie below the configured storage root.
  const target = path.resolve(root, ...relative.split('/'));
  if (!target.startsWith(root + path.sep)) throw new Error('Storage path escaped root');
  // Start at the filesystem root so the checks also cover the storage root's ancestors.
  const parsed = path.parse(target);
  let current = parsed.root;
  const parts = target.slice(parsed.root.length).split(path.sep);
  // Inspect each component without following links. Every parent must be a directory.
  for (let i = 0; i < parts.length; i++) {
    current = path.join(current, parts[i]!);
    try {
      const stat = await fs.lstat(current);
      if (stat.isSymbolicLink() || (i < parts.length - 1 && !stat.isDirectory()))
        throw new Error('Unsafe storage path');
    } catch (error) {
      // Allow missing paths for future writes and propagate other filesystem errors.
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      // Create only missing parents, leaving the final entry for the caller.
      if (createParents && i < parts.length - 1) {
        await fs.mkdir(current, { mode: 0o700 }).catch((mkdirError: NodeJS.ErrnoException) => {
          // Another request may have created this directory since the initial check.
          if (mkdirError.code !== 'EEXIST') throw mkdirError;
        });
        // Verify the resulting directory regardless of which request created it.
        const created = await fs.lstat(current);
        if (created.isSymbolicLink() || !created.isDirectory())
          throw new Error('Unsafe storage path');
      }
    }
  }
  return target;
}

// Manage staged uploads, finalized images, and their companion JSON files on disk.
export const localStorage: FileStorage = {
  // Create a unique temporary directory and return its storage-relative path.
  async stage() {
    const relative = `staging/${randomUUID()}`;
    await fs.mkdir(await safePath(relative, true), { mode: 0o700 }); // mode: 0o700 = drwx------ mean only the owner can read/write/execute 
    return relative;
  },
  // Validate the image key and prepare its destination directories.
  async finalize(source, file) {
    if (!keyPattern.test(file.key)) throw new Error('Invalid storage key');
    const target = await safePath(file.key, true);
    // Write metadata first so a crash never leaves an untracked finalized file.
    await fs.writeFile(await safePath(file.key + '.json'), JSON.stringify(file), {
      flag: 'wx',
      mode: 0o600,  // mode: 0o600 = -rw------- mean only the owner can read/write
    });
    // Copy the processed image without overwriting an existing file.
    await fs.copyFile(source, target, constants.COPYFILE_EXCL);
  },
  // Read the companion JSON file for a valid image key.
  async readMetadata(key) {
    if (!keyPattern.test(key)) throw new Error('Invalid storage key');
    const data = JSON.parse(await fs.readFile(await safePath(key + '.json'), 'utf8')) as StoredFile;
    // Confirm the record describes the requested WebP image before returning it.
    if (data.key !== key || data.mime !== 'image/webp') throw new Error('Invalid storage metadata');
    return data;
  },
  // Delete the image and its metadata, tolerating either file being absent.
  async remove(key) {
    if (!keyPattern.test(key)) throw new Error('Invalid storage key');
    await fs.rm(await safePath(key), { force: true });
    await fs.rm(await safePath(key + '.json'), { force: true });
  },
};

// Limit cleanup to a single generated directory under staging.
export async function removeStage(relative: string) {
  if (!/^staging\/[a-f0-9-]{36}$/.test(relative)) throw new Error('Invalid staging key');
  const dir = await safePath(relative);
  // Only our flat, generated entries are removed; never recursively follow links.
  for (const name of await fs.readdir(dir).catch((error: NodeJS.ErrnoException) => {
    // An already removed directory has no entries left to clean up.
    if (error.code === 'ENOENT') return [] as string[];
    throw error;
  })) {
    // Check each path and stop if an entry is anything other than a regular file.
    const file = await safePath(`${relative}/${name}`);
    if (!(await fs.lstat(file)).isFile()) throw new Error('Unexpected staging entry');
    await fs.unlink(file);
  }
  // Remove the empty directory and tolerate concurrent cleanup.
  await fs.rmdir(dir).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
  });
}
