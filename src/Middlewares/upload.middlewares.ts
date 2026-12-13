// Load request types, upload parsing, storage helpers, and validation utilities.
import type { Request, RequestHandler } from 'express';
import type { ZodType } from 'zod';
import multer from 'multer';
import { randomUUID } from 'node:crypto';
import { Types } from 'mongoose';
import { rateLimit } from 'express-rate-limit';
import {
  ApplicationException,
  BadRequestException,
  NotFoundException,
  UnauthorizedException,
} from '../Utils/response/error.response';
import { localStorage, removeStage, safePath } from '../Utils/storage/local.storage';
import { storageConfig } from '../Utils/storage/storage.config';
import { checkFilename, inspectImage } from '../Utils/storage/file.inspection';
import { activeUploads } from '../Utils/storage/upload.cleanup';
import { storageService } from '../Utils/storage/storage.service';
import type { StoredFile, UploadPolicy } from '../Utils/storage/storage.types';
import { convertMultipart } from './multipart.validation';
import { validations } from './validation.middlewares';

// Keep the target record ID and any existing owner snapshot available during the request.
interface UploadContext {
  id: Types.ObjectId;
  expected?: { value: unknown };
}
// Associate upload context with each request without retaining it indefinitely.
const contexts = new WeakMap<object, UploadContext>();
export const uploadId = (req: object) => contexts.get(req)?.id;
export const uploadExpected = (req: object) => contexts.get(req)?.expected;
// Track active multipart requests within this server process.
let concurrent = 0;
// Apply the request rate limit only to multipart uploads.
export const uploadLimiter = rateLimit({
  windowMs: 15 * 60000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: (req) => !req.is('multipart/form-data'),
});

// Validate image URLs supplied as body fields before they reach the route handler.
function validateURLs(req: Request, policy: UploadPolicy) {
  for (const field of policy.fields) {
    // Skip absent fields and require actual uploaded files for banners and avatars.
    const values = req.body?.[field.name];
    if (values === undefined) continue;
    if (policy.module === 'banners') throw new BadRequestException('Banner image must be an uploaded file');
    if (policy.module === 'users') throw new BadRequestException('Avatar must be an uploaded file');
    // Check both single URLs and arrays; leave non-string shape errors to Zod.
    for (const value of Array.isArray(values) ? values : [values]) {
      if (typeof value !== 'string') continue; // Zod reports shape errors.
      let url: URL;
      let pathname: string;
      // Parse the URL and decode its path so encoded paths receive the same checks.
      try {
        url = new URL(value);
        pathname = decodeURIComponent(url.pathname);
      } catch {
        throw new BadRequestException('Invalid image URL');
      }
      // Allow HTTP(S) URLs without credentials and reject paths under /media.
      if (
        !['http:', 'https:'].includes(url.protocol) ||
        url.username ||
        url.password ||
        /^\/media(?:\/|$)/i.test(pathname)
      ) {
        throw new BadRequestException('Use uploaded files or external HTTP(S) image URLs');
      }
    }
  }
}

// Wrap a route handler with upload parsing, validation, image storage, and cleanup.
export function uploadRoute(
  policy: UploadPolicy,
  schemas: { body?: ZodType; params?: ZodType },
  handler: RequestHandler<any, any, any>,
): RequestHandler {
  return async (req, res, next) => {
    // Track temporary storage, capacity usage, and finalized files for cleanup.
    let stage: string | undefined;
    let acquired = false;
    let executingHandler = false;
    const promoted: string[] = [];

    try {
      // Validate ordinary requests and pass them directly to the route handler.
      if (!req.is('multipart/form-data')) {
        validateURLs(req, policy);
        validations(schemas)(req, res, (error) => {
          if (error) throw error;
        });
        await handler(req, res, next);
        return;
      }

      // Require the appropriate authenticated user or administrator for uploads.
      const principal = policy.module === 'users' ? req.user : req.admin;
      if (!principal) throw new UnauthorizedException('Authentication required');

      // Reserve an upload slot, rejecting requests when process capacity is exhausted.
      const config = storageConfig();
      if (concurrent >= config.concurrency)
        throw new ApplicationException('Upload capacity reached; retry later', 503);
      concurrent++;
      acquired = true;

      // Validate route parameters before using them to identify the target record.
      if (schemas.params)
        validations({ params: schemas.params })(req, res, (error) => {
          if (error) throw error;
        });

      // Use the current user, an existing record ID, or a new ID as the upload owner.
      const param = policy.param ? req.params[policy.param] : undefined;

      const id =
        policy.module === 'users'
          ? principal._id
          : param
            ? new Types.ObjectId(String(param))
            : new Types.ObjectId();

      const context: UploadContext = { id };

      // Confirm existing owners exist and retain their snapshot for downstream checks.
      if (param || policy.module === 'users') {
        const owner = await storageService.owner(policy.module, id.toString());
        if (!owner) throw new NotFoundException('Upload owner not found');
        context.expected = owner;
      }

      // Expose this request's owner information through the upload context helpers.
      contexts.set(req, context);

      // Derive file limits and a total request budget with room for multipart overhead.
      const maxCount = policy.fields.reduce((sum, field) => sum + field.maxCount, 0);
      const maxBytes = Math.max(...policy.fields.map((field) => field.maxBytes));
      const maxTotal =
        policy.fields.reduce((sum, field) => sum + field.maxCount * field.maxBytes, 0) + 256 * 1024;


      // Reject an oversized declared request before creating temporary storage.
      if (Number(req.headers['content-length'] ?? 0) > maxTotal)
        throw new ApplicationException('Upload request too large', 413);

      // Create a staging directory and mark it active while the upload is in progress.
      stage = await localStorage.stage();
      activeUploads.add(stage);

      const destination = await safePath(stage);

      // Configure Multer to accept only policy-defined fields and stage incoming files.
      const parser = multer({
        preservePath: true,
        // Store files under generated names instead of client-supplied filenames.
        storage: multer.diskStorage({
          destination,
          filename: (_req, _file, cb) => cb(null, randomUUID()),
        }),
        // Bound file sizes, form fields, and multipart parser complexity.
        limits: {
          fileSize: maxBytes,
          files: maxCount,
          fields: 20,
          fieldSize: 16384,
          parts: maxCount + 20,
          fieldNameSize: 64,
          headerPairs: 100,
          ...{ fieldNestingDepth: 0, fieldArrayIndexLimit: 0 },
        },
        // Reject disallowed filenames or declared MIME types before writing the file.
        fileFilter: (_req, file, cb) => {
          try {
            checkFilename(file.originalname, file.mimetype);
            cb(null, true);
          } catch (error) {
            cb(error as Error);
          }
        },
      }).fields(
        policy.fields.map((field) => ({
          name: field.name,
          maxCount: field.maxCount,
        })),
      );

      // Enforce the total byte budget even if Content-Length is missing or inaccurate.
      let total = 0;
      const countBytes = (chunk: Buffer) => {
        total += chunk.length;
        if (total > maxTotal) req.destroy();
      };

      // Abort uploads that take too long and monitor bytes while parsing the request.
      const timer = setTimeout(() => req.destroy(), config.timeoutMs);
      timer.unref();
      req.on('data', countBytes);

      try {
        // Adapt Multer's callback API so upload completion can be awaited.
        await new Promise<void>((resolve, reject) =>
          parser(req, res, (error) => (error ? reject(error) : resolve())),
        );
      } catch (error) {
        // Preserve application errors and translate parser failures into HTTP errors.
        if (error instanceof ApplicationException) throw error;
        const oversized = error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE';
        throw new ApplicationException(
          oversized
            ? 'Uploaded file too large'
            : 'Invalid multipart upload or upload limit exceeded',
          oversized ? 413 : 400,
        );
      } finally {
        // Always release the timeout and stream listener after parsing finishes.
        clearTimeout(timer);
        req.off('data', countBytes);
      }
      // Stop processing requests that were interrupted or exceeded the total budget.
      if (req.readableAborted || total > maxTotal)
        throw new BadRequestException('Upload interrupted or too large');

      // Normalize multipart text fields, then check any supplied image URLs.
      convertMultipart(req.body, policy);

      validateURLs(req, policy);

      // Collect parsed files and prepare a queue of image conversions and metadata.
      const files = (req.files ?? {}) as Record<string, Express.Multer.File[]>;
      const pending: {
        source: Express.Multer.File;
        output: string;
        metadata: StoredFile;
        maxBytes: number;
      }[] = [];


      // Process each configured upload field and reject mixed file/text input for it.
      for (const field of policy.fields) {
        const entries = files[field.name] ?? [];
        if (!entries.length) continue;
        if (req.body[field.name] !== undefined)
          throw new BadRequestException(`Conflicting file and form field: ${field.name}`);

        const urls: string[] = [];

        // Assign each image a WebP destination, public URL, and ownership metadata.
        for (const source of entries) {
          const name = randomUUID() + '.webp';
          const key = `${policy.module}/${id.toString()}/${field.folder}/${name}`;
          const url = `${config.publicUrl}/${key}`;
          urls.push(url);
          pending.push({
            source,
            output: await safePath(`${stage}/${name}`),
            maxBytes: field.maxBytes,
            metadata: {
              key,
              url,
              module: policy.module,
              ownerId: id.toString(),
              uploadedBy: principal._id.toString(),
              field: field.name,
              size: 0,
              width: 0,
              height: 0,
              mime: 'image/webp',
              createdAt: new Date().toISOString(),
            },
          });
        }
        // Supply generated URLs in the shape expected by the body schema and handler.
        req.body[field.name] = field.multiple ? urls : urls[0];
      }

      // Validate the completed request body before performing image conversion.
      validations(schemas)(req, res, (error) => {
        if (error) throw error;
      });

      // Inspect and convert each image, filling in its measured storage metadata.
      for (const item of pending) {
        Object.assign(item.metadata, await inspectImage(item.source, item.output, item.maxBytes));
      }

      // Avoid finalizing files when the connection has already been interrupted.
      if (req.readableAborted || res.destroyed) throw new BadRequestException('Upload interrupted');

      // Finalize validated images and keep their keys protected from active cleanup.
      for (const item of pending) {
        activeUploads.add(item.metadata.key);
        promoted.push(item.metadata.key);
        await localStorage.finalize(item.output, item.metadata);
      }
      // Hand the validated request to the route handler after files are finalized.
      executingHandler = true;
      await handler(req, res, next);
    } catch (error) {
      // Forward errors, hiding unexpected upload internals behind a generic failure.
      next(
        acquired && !executingHandler && !(error instanceof ApplicationException)
          ? new ApplicationException('File upload failed', 500)
          : error,
      );
    } finally {
      // Release request-specific context regardless of success or failure.
      contexts.delete(req);
      // Finalized files are reconciled after a grace period. A failed database
      // response can be an ambiguous commit, so immediate deletion is unsafe.
      for (const key of promoted) activeUploads.delete(key);
      // Remove temporary files; leave failed cleanup for the reconciliation process.
      if (stage) {
        try {
          await removeStage(stage);
        } catch {
          console.error('Staging cleanup failed; reconciliation will retry');
        }
        activeUploads.delete(stage);
      }
      // Return the upload slot only if this request successfully reserved one.
      if (acquired) concurrent--;
    }
  };
}
