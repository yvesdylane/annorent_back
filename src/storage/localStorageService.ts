import { Injectable } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';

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
  }): Promise<{ relativePath: string; absolutePath: string; filename: string }> {
    const { file, subdir, maxSizeBytes = 1500000 } = options;
    if (!file) throw new Error('No file provided');
    if (file.size > maxSizeBytes) {
      throw new Error(`File too large. Max size is ${Math.round(maxSizeBytes / 1024)}KB`);
    }

    const allowed = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.mimetype)) {
      throw new Error('Invalid file type. Only JPG, PNG, WEBP are allowed');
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
    return path.join(this.uploadsRoot, relativePath);
  }
}
