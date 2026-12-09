import { BadRequestException, Injectable } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';

const DEFAULT_ALLOWED = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];

// Content types for files served back from local storage, keyed by extension.
const CONTENT_TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.pdf': 'application/pdf',
};

@Injectable()
export class LocalStorageService {
  private uploadsRoot = path.join(process.cwd(), 'uploads');

  constructor() {
    fs.mkdirSync(this.uploadsRoot, { recursive: true });
  }

  async uploadFile(options: {
    file: Express.Multer.File;
    subdir: string;
    maxSizeBytes?: number;
    allowedMimeTypes?: string[];
  }): Promise<{ relativePath: string; absolutePath: string; filename: string }> {
    const { file, subdir, maxSizeBytes = 1500000, allowedMimeTypes = DEFAULT_ALLOWED } = options;
    if (!file) throw new BadRequestException('No file provided');
    if (file.size > maxSizeBytes) {
      throw new BadRequestException(`File too large. Max size is ${Math.round(maxSizeBytes / 1024)}KB`);
    }

    if (!allowedMimeTypes.includes(file.mimetype)) {
      throw new BadRequestException(`Invalid file type. Allowed: ${allowedMimeTypes.join(', ')}`);
    }

    const dir = path.join(this.uploadsRoot, subdir);
    fs.mkdirSync(dir, { recursive: true });

    const ext = path.extname(file.originalname).toLowerCase() || '.jpg';
    const filename = `${crypto.randomUUID()}${ext}`;
    const absolutePath = path.join(dir, filename);
    fs.writeFileSync(absolutePath, file.buffer);

    const relativePath = path.join(subdir, filename).replace(/\\/g, '/');
    return { relativePath, absolutePath, filename };
  }

  async deleteFile(relativePath: string): Promise<void> {
    try {
      const absolutePath = path.join(this.uploadsRoot, relativePath);
      if (fs.existsSync(absolutePath)) {
        fs.unlinkSync(absolutePath);
      }
    } catch {
      // ignore
    }
  }

  getAbsolutePath(relativePath: string): string {
    const absolutePath = path.resolve(this.uploadsRoot, relativePath);
    // A stored key must never resolve outside the uploads folder.
    if (!absolutePath.startsWith(this.uploadsRoot + path.sep)) {
      throw new Error('Invalid storage path');
    }
    return absolutePath;
  }

  contentTypeFor(relativePath: string): string {
    return CONTENT_TYPES[path.extname(relativePath).toLowerCase()] ?? 'application/octet-stream';
  }
}
