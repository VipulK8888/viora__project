import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { env } from '../config/env.js';

const ROOT_STORAGE_DIR = path.resolve(process.cwd(), env.STORAGE_LOCAL_DIR);

export function resolveSafeStoragePath(storageKey: string): string {
  const normalized = storageKey.replace(/\\/g, '/').replace(/^\/+/, '');
  if (normalized.includes('..')) {
    throw new Error('Invalid storage key');
  }
  const target = path.resolve(ROOT_STORAGE_DIR, normalized);
  if (!target.startsWith(ROOT_STORAGE_DIR)) {
    throw new Error('Storage path traversal blocked');
  }
  return target;
}

export async function savePrivateFile(
  folder: 'logos' | 'pdfs' | 'attachments' | 'exports',
  extension: string,
  buffer: Buffer,
): Promise<string> {
  const safeExt = extension.replace(/[^a-zA-Z0-9.]/g, '').toLowerCase();
  const fileName = `${Date.now()}-${crypto.randomUUID()}${safeExt.startsWith('.') ? safeExt : `.${safeExt}`}`;
  const storageKey = `${folder}/${fileName}`;
  const fullPath = resolveSafeStoragePath(storageKey);
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, buffer);
  return storageKey;
}

export async function readPrivateFile(storageKey: string): Promise<Buffer> {
  const fullPath = resolveSafeStoragePath(storageKey);
  return fs.readFile(fullPath);
}

export async function deletePrivateFile(storageKey: string): Promise<void> {
  try {
    const fullPath = resolveSafeStoragePath(storageKey);
    await fs.unlink(fullPath);
  } catch {
    // Ignore missing files on cleanup
  }
}
