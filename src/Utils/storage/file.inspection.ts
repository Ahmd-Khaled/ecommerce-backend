// Use filesystem checks, Sharp, and storage limits to validate uploaded images.
import path from 'node:path';
import { stat } from 'node:fs/promises';
import sharp from 'sharp';
import { BadRequestException } from '../response/error.response';
import { storageConfig } from './storage.config';

// Avoid libvips retaining open file handles after processing (notably on Windows).
sharp.cache({ memory: 32, files: 0, items: 100 });

// Map each supported file signature to its MIME type and accepted filename extensions.
const formats: Record<string, { mime: string; extensions: string[] }> = {
  jpg: { mime: 'image/jpeg', extensions: ['.jpg', '.jpeg'] },
  png: { mime: 'image/png', extensions: ['.png'] },
  webp: { mime: 'image/webp', extensions: ['.webp'] },
};

// Check the client-supplied filename and MIME type before inspecting the file contents.
export function checkFilename(name: string, mime: string) {
  // Reject long names, unsafe characters, leading dots, trailing dots or spaces, and Windows device names.
  if (
    name.length > 180 ||
    /[\x00-\x1f\x7f<>:"/\\|?*]/.test(name) ||
    name.startsWith('.') ||
    /[. ]$/.test(name) ||
    /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)
  ) {
    throw new BadRequestException('Unsafe upload filename');
  }
  // Require the extension and declared MIME type to match the same supported format.
  const ext = path.extname(name).toLowerCase();
  if (
    !Object.values(formats).some(
      (format) => format.mime === mime && format.extensions.includes(ext),
    )
  ) {
    throw new BadRequestException('Only JPEG, PNG and WebP images are allowed');
  }
}

// Validate a staged image, write a WebP copy, and return the output size and dimensions.
export async function inspectImage(file: Express.Multer.File, output: string, maxBytes: number) {
  // Require positive integer byte counts and enforce the field's upload limit.
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0 ||
    !Number.isSafeInteger(file.size) || file.size <= 0 || file.size > maxBytes)
    throw new BadRequestException('Invalid image size');
  // Recheck the original name and MIME type before reading the staged file.
  checkFilename(file.originalname, file.mimetype);
  const config = storageConfig();
  try {
    // Confirm the staged path points to a regular file matching Multer's byte count.
    const source = await stat(file.path);
    if (!source.isFile() || source.size !== file.size || source.size > maxBytes)
      throw new Error('Invalid on-disk image size');
    // Node 22+ supports require(esm); file-type has no top-level await.
    const { fileTypeFromFile } = require('file-type') as {
      fileTypeFromFile(path: string): Promise<{ ext: string; mime: string } | undefined>;
    };
    // Compare the file signature with both the declared MIME type and the filename extension.
    const detected = await fileTypeFromFile(file.path);
    const format = detected && formats[detected.ext];
    if (
      !format ||
      detected!.mime !== file.mimetype ||
      !format.extensions.includes(path.extname(file.originalname).toLowerCase())
    )
      throw new Error('Signature mismatch');
    // Keep Sharp's safety limits enabled, cap input pixels, and treat warnings as errors.
    const options = {
      limitInputPixels: config.maxPixels,
      failOn: 'warning' as const,
      unlimited: false,
      sequentialRead: true,
    };
    // Cross-check Sharp's format against the signature, accounting for its 'jpeg' spelling.
    const metadata = await sharp(file.path, options).metadata();
    if (metadata.format !== (detected!.ext === 'jpg' ? 'jpeg' : detected!.ext))
      throw new Error('Decoded format mismatch');
    // Require known dimensions within the configured bounds and a single page or frame.
    if (
      !metadata.width ||
      !metadata.height ||
      metadata.width > config.maxDimension ||
      metadata.height > config.maxDimension ||
      (metadata.pages ?? 1) !== 1
    )
      throw new Error('Image dimensions or animation rejected');
    // Estimate the memory budget for decoding the image.
    const pixels = metadata.width * metadata.height;
    // Budget a full decoded raster, including 16-bit PNG and CMYK JPEG input.
    // This is not a process RSS limit: codecs also need working memory.
    const bytesPerSample = metadata.depth === 'uchar' ? 1 : metadata.depth === 'ushort' ? 2 : 0;
    // Only allow 8-bit or 16-bit unsigned samples with up to four channels.
    if (!bytesPerSample || !metadata.channels || metadata.channels > 4 ||
      !Number.isSafeInteger(pixels) || pixels > config.maxPixels ||
      pixels * metadata.channels * bytesPerSample > config.maxDecodedBytes)
      throw new Error('Decoded image memory budget exceeded');
    // Apply EXIF orientation and encode the WebP with a ten-second processing timeout.
    const result = await sharp(file.path, options)
      .rotate()
      .webp({ quality: 85 })
      .timeout({ seconds: 10 })
      .toFile(output);
    // Conversion can increase file size, so enforce the byte limit again on the output.
    if (result.size > maxBytes) throw new Error('Processed image exceeds limit');
    // Report the final dimensions because orientation correction can swap width and height.
    return { size: result.size, width: result.width, height: result.height };
  } catch {
    // Return a consistent client error without exposing filesystem or decoder details.
    throw new BadRequestException('Invalid, unsupported, or oversized image content');
  }
}
