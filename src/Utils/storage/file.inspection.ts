import path from 'node:path';
import { stat } from 'node:fs/promises';
import sharp from 'sharp';
import { BadRequestException } from '../response/error.response';
import { storageConfig } from './storage.config';

// Avoid libvips retaining open file handles after processing (notably on Windows).
sharp.cache({ memory: 32, files: 0, items: 100 });

const formats: Record<string, { mime: string; extensions: string[] }> = {
  jpg: { mime: 'image/jpeg', extensions: ['.jpg', '.jpeg'] },
  png: { mime: 'image/png', extensions: ['.png'] },
  webp: { mime: 'image/webp', extensions: ['.webp'] },
};

export function checkFilename(name: string, mime: string) {
  if (
    name.length > 180 ||
    /[\x00-\x1f\x7f<>:"/\\|?*]/.test(name) ||
    name.startsWith('.') ||
    /[. ]$/.test(name) ||
    /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)
  ) {
    throw new BadRequestException('Unsafe upload filename');
  }
  const ext = path.extname(name).toLowerCase();
  if (
    !Object.values(formats).some(
      (format) => format.mime === mime && format.extensions.includes(ext),
    )
  ) {
    throw new BadRequestException('Only JPEG, PNG and WebP images are allowed');
  }
}

export async function inspectImage(file: Express.Multer.File, output: string, maxBytes: number) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0 ||
      !Number.isSafeInteger(file.size) || file.size <= 0 || file.size > maxBytes)
    throw new BadRequestException('Invalid image size');
  checkFilename(file.originalname, file.mimetype);
  const config = storageConfig();
  try {
    const source = await stat(file.path);
    if (!source.isFile() || source.size !== file.size || source.size > maxBytes)
      throw new Error('Invalid on-disk image size');
    // Node 22+ supports require(esm); file-type has no top-level await.
    const { fileTypeFromFile } = require('file-type') as {
      fileTypeFromFile(path: string): Promise<{ ext: string; mime: string } | undefined>;
    };
    const detected = await fileTypeFromFile(file.path);
    const format = detected && formats[detected.ext];
    if (
      !format ||
      detected!.mime !== file.mimetype ||
      !format.extensions.includes(path.extname(file.originalname).toLowerCase())
    )
      throw new Error('Signature mismatch');
    const options = {
      limitInputPixels: config.maxPixels,
      failOn: 'warning' as const,
      unlimited: false,
      sequentialRead: true,
    };
    const metadata = await sharp(file.path, options).metadata();
    if (metadata.format !== (detected!.ext === 'jpg' ? 'jpeg' : detected!.ext))
      throw new Error('Decoded format mismatch');
    if (
      !metadata.width ||
      !metadata.height ||
      metadata.width > config.maxDimension ||
      metadata.height > config.maxDimension ||
      (metadata.pages ?? 1) !== 1
    )
      throw new Error('Image dimensions or animation rejected');
    const pixels = metadata.width * metadata.height;
    // Budget a full decoded raster, including 16-bit PNG and CMYK JPEG input.
    // This is not a process RSS limit: codecs also need working memory.
    const bytesPerSample = metadata.depth === 'uchar' ? 1 : metadata.depth === 'ushort' ? 2 : 0;
    if (!bytesPerSample || !metadata.channels || metadata.channels > 4 ||
        !Number.isSafeInteger(pixels) || pixels > config.maxPixels ||
        pixels * metadata.channels * bytesPerSample > config.maxDecodedBytes)
      throw new Error('Decoded image memory budget exceeded');
    const result = await sharp(file.path, options)
      .rotate()
      .webp({ quality: 85 })
      .timeout({ seconds: 10 })
      .toFile(output);
    if (result.size > maxBytes) throw new Error('Processed image exceeds limit');
    return { size: result.size, width: result.width, height: result.height };
  } catch {
    throw new BadRequestException('Invalid, unsupported, or oversized image content');
  }
}
