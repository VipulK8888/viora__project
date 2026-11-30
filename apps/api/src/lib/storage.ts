import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { prisma } from './prisma.js';

const ROOT_STORAGE_DIR = path.resolve(process.cwd(), env.STORAGE_LOCAL_DIR);

export function resolveSafeStoragePath(storageKey: string): string {
  const normalized = storageKey.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized || normalized.includes('..')) {
    throw new Error('Invalid storage key');
  }
  const target = path.resolve(ROOT_STORAGE_DIR, normalized);
  const rel = path.relative(ROOT_STORAGE_DIR, target);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error('Storage path traversal blocked');
  }
  return target;
}

export async function savePrivateFile(
  folder: 'logos' | 'pdfs' | 'attachments' | 'exports',
  extension: string,
  buffer: Buffer,
  mimeType?: string,
): Promise<string> {
  const safeExt = extension.replace(/[^a-zA-Z0-9.]/g, '').toLowerCase();
  const fileName = `${Date.now()}-${crypto.randomUUID()}${safeExt.startsWith('.') ? safeExt : `.${safeExt}`}`;
  const storageKey = `${folder}/${fileName}`;

  if (env.STORAGE_DRIVER === 'database' || process.env.VERCEL === '1') {
    await prisma.storedFile.create({
      data: {
        storageKey,
        mimeType: mimeType ?? null,
        data: Uint8Array.from(buffer),
      },
    });
  } else {
    const fullPath = resolveSafeStoragePath(storageKey);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, buffer);
  }
  return storageKey;
}

export async function readPrivateFile(storageKey: string): Promise<Buffer> {
  if (env.STORAGE_DRIVER === 'database' || process.env.VERCEL === '1') {
    const record = await prisma.storedFile.findUnique({ where: { storageKey } });
    if (!record) {
      throw new Error('Stored file not found');
    }
    return Buffer.from(record.data);
  }

  const fullPath = resolveSafeStoragePath(storageKey);
  return fs.readFile(fullPath);
}

export async function deletePrivateFile(storageKey: string): Promise<void> {
  if (env.STORAGE_DRIVER === 'database' || process.env.VERCEL === '1') {
    await prisma.storedFile.deleteMany({ where: { storageKey } });
    return;
  }

  try {
    const fullPath = resolveSafeStoragePath(storageKey);
    await fs.unlink(fullPath);
  } catch {
    // Ignore missing files on cleanup
  }
}
