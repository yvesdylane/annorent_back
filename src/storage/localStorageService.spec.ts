import { BadRequestException } from '@nestjs/common';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { LocalStorageService } from './localStorageService.js';

function file(overrides: Partial<Express.Multer.File> = {}): Express.Multer.File {
  return {
    fieldname: 'file',
    originalname: 'photo.jpg',
    encoding: '7bit',
    mimetype: 'image/jpeg',
    size: 10,
    buffer: Buffer.from('0123456789'),
    ...overrides,
  } as Express.Multer.File;
}

describe('LocalStorageService', () => {
  let root: string;
  let storage: LocalStorageService;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'annorent-storage-'));
    process.env.UPLOADS_ROOT = root;
    storage = new LocalStorageService();
  });

  afterEach(() => {
    delete process.env.UPLOADS_ROOT;
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('stores an allowed image under the subfolder', async () => {
    const saved = await storage.uploadFile({ file: file(), subdir: 'media/p1' });
    expect(saved.relativePath).toMatch(/^media\/p1\/[0-9a-f-]+\.jpg$/);
    expect(fs.readFileSync(path.join(root, saved.relativePath), 'utf8')).toBe('0123456789');
  });

  it('accepts the caller’s own types, e.g. PDFs for KYC', async () => {
    const saved = await storage.uploadFile({
      file: file({ mimetype: 'application/pdf', originalname: 'niu.pdf' }),
      subdir: 'kyc',
      allowedMimeTypes: ['image/jpeg', 'application/pdf'],
    });
    expect(saved.filename.endsWith('.pdf')).toBe(true);
  });

  it('rejects a type the caller did not allow with a 400', async () => {
    await expect(
      storage.uploadFile({ file: file({ mimetype: 'application/pdf' }), subdir: 'media' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects an oversized file with a 400', async () => {
    await expect(
      storage.uploadFile({ file: file({ size: 2_000_000 }), subdir: 'media', maxSizeBytes: 1_000_000 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects a missing file with a 400', async () => {
    await expect(
      storage.uploadFile({ file: undefined as unknown as Express.Multer.File, subdir: 'media' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('names the stored file from the MIME type, not the client filename', async () => {
    const saved = await storage.uploadFile({ file: file({ originalname: 'evil.html' }), subdir: 'media' });
    expect(saved.filename.endsWith('.jpg')).toBe(true);
  });

  it('serves the right content type per extension', () => {
    expect(storage.contentTypeFor('a/b.png')).toBe('image/png');
    expect(storage.contentTypeFor('a/b.WEBP')).toBe('image/webp');
    expect(storage.contentTypeFor('a/b.mp4')).toBe('video/mp4');
    expect(storage.contentTypeFor('a/b.pdf')).toBe('application/pdf');
    expect(storage.contentTypeFor('a/b.exe')).toBe('application/octet-stream');
  });

  it('refuses storage keys that escape the uploads folder', () => {
    expect(() => storage.getAbsolutePath('../../etc/passwd')).toThrow();
    expect(() => storage.getAbsolutePath('/etc/passwd')).toThrow();
    expect(storage.getAbsolutePath('media/x.jpg')).toBe(path.join(root, 'media/x.jpg'));
  });

  it('deletes stored files but never outside the uploads folder', async () => {
    const saved = await storage.uploadFile({ file: file(), subdir: 'media' });
    const outside = path.join(root, '..', `outside-${path.basename(root)}.txt`);
    fs.writeFileSync(outside, 'keep');
    await storage.deleteFile(saved.relativePath);
    await storage.deleteFile(path.relative(root, outside));
    expect(fs.existsSync(path.join(root, saved.relativePath))).toBe(false);
    expect(fs.existsSync(outside)).toBe(true);
    fs.rmSync(outside);
  });
});
