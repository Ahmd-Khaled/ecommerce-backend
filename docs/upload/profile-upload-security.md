# Profile upload security improvements

Date: 2026-12-03

## Rate limiting

`PATCH /api/v1/auth/profile` now uses a dedicated per-IP budget of 60 requests per 15 minutes, before authentication. JSON, multipart, invalid, and unauthenticated requests all consume this budget. Exceeding it returns HTTP 429 with the existing limiter JSON response and standard rate-limit headers. This allows routine profile edits while bounding repeated authentication, validation, and upload work.

The existing multipart-only `uploadLimiter` remains after authentication, with its independent 30 requests per 15 minutes budget. JSON requests do not consume that budget. Counters use the project's existing in-process store; separate server processes have separate budgets.

## Image inspection

The audit confirmed existing signature detection, decoder format verification, warning-sensitive full decoding, animation rejection, WebP re-encoding, metadata stripping, and a 10-second processing timeout. These protections remain in place. Only JPEG, PNG, and WebP are accepted, and their detected content must agree with the declared MIME type and extension.

Added protections:

- Require positive safe-integer byte limits and reported file sizes.
- Verify the actual staged file is a regular file and its disk size matches the reported size before inspecting content. Avatar files retain their 2 MiB limit.
- Explicitly retain Sharp's native decoder safety checks and sequential reading.
- Independently check the decoded pixel count alongside the existing decoder pixel limit and width/height limits. Defaults remain 20 million pixels and 8192 pixels per dimension.
- Bound the decoded raster using width × height × channels × bytes per sample before full decoding. Accept supported 8-bit and 16-bit samples with at most four channels. `UPLOAD_MAX_DECODED_BYTES` defaults to 160,000,000 bytes and accepts integers from 1 through 320,000,000.
- Cap Sharp's operation cache at 32 MiB and 100 items while retaining zero cached file handles.

The raster budget and cache limit are not hard process-memory limits. Codec working buffers and simultaneous uploads also consume memory; the existing upload concurrency limit (default four) remains. Hard RSS/CPU limits require deployment-level resource isolation, as described in [Sharp's security documentation](https://sharp.pixelplumbing.com/security/). Decoder options follow [Sharp's constructor documentation](https://sharp.pixelplumbing.com/api-constructor/).

## Compatibility and storage lifecycle

Request fields, response shapes, profile business logic, ownership checks, output URLs, WebP quality, and normalization are unchanged. Invalid image content continues to return HTTP 400; multipart parser size violations retain HTTP 413. Staging, promotion, persistence snapshots, cleanup, and orphan reconciliation are unchanged. The shared inspection improvements also protect category, product, and banner image uploads.

## Changed files

- `src/Utils/middleware/rate-limit.ts`: dedicated profile limiter.
- `src/Modules/auth/auth.routes.ts`: apply it before authentication.
- `src/Utils/storage/storage.config.ts`: decoded-raster budget.
- `src/Utils/storage/file.inspection.ts`: disk-size and memory checks, explicit decoder safety, cache bounds.
- `tests/upload.routes.test.cjs`: actual profile-route JSON/multipart/shared budgets, unauthenticated attempts, and independent multipart limiter.
- `tests/upload.test.cjs`: malformed content, signature mismatch, excessive width/height, decoded-memory rejection, disk-size mismatch, and valid PNG/JPEG/WebP avatars.
- `docs/upload/profile-upload-security.md`: this report.

## Validation

- `npm run test:upload`: build succeeded; all 22 upload tests passed, including existing cleanup, reconciliation, animation, pixel-limit, and storage-race coverage.
- `node --test tests/auth*.test.cjs`: 53 passed, 2 MongoDB integration tests skipped, zero failures.
- `node --test tests/upload.routes.test.cjs`: all 5 passed after strengthening mixed-budget assertions and test temporary-directory cleanup.
- `npm run lint`: attempted; unavailable because the repository defines no lint script or linter configuration. No lint success is claimed.
- `git diff --check`: no whitespace errors.
