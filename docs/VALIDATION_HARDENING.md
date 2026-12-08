# Validation middleware hardening

Implementation report dated December 6, 2026.

This change strengthens the existing validation middleware and adds separate transport checks. It preserves the `validations(schema)` export, route schema structure, validation error shape, and assignment of successfully parsed data to Express request sections. It is not a claim that every requirement in the original security audit is fully implemented.

## Findings and changes

| Finding | Change |
| --- | --- |
| Structural inspection did not explicitly reject prototype-pollution keys or MongoDB operator keys | Reject `__proto__`, `prototype`, `constructor`, keys starting with `$`, and keys containing `.` before schema parsing and after transformations |
| Existing complexity checks did not impose individual string or array limits | Add maximum string, array, and property-name lengths |
| Cycles were skipped during inspection and could reach recursive schemas | Reject repeated object references, including cycles |
| Query arrays could reach coercing schemas | Reject arrays and nested objects in query values before parsing |
| Markup scanning applied to credentials, browser headers, and cookies | Exclude credential field values and header/cookie values from the markup heuristic, without decoding or modifying them |
| Application bootstrap lacked centralized transport checks | Add `requestSecurity` for selected headers, raw query count, duplicate authentication cookies, and refresh-cookie origin checks |
| Product page numbers had no explicit upper bound | Limit product listing `page` to 1,000,000 |

## Files changed

| File | Purpose |
| --- | --- |
| [validation.middlewares.ts](../src/Middlewares/validation.middlewares.ts) | Structural guards, size limits, query checks, and selective markup inspection |
| [request-security.middlewares.ts](../src/Middlewares/request-security.middlewares.ts) | New transport and refresh-cookie origin middleware |
| [app.controller.ts](../src/app.controller.ts) | Register `requestSecurity` after cookie parsing and before route parsers/routers |
| [product.validation.ts](../src/Modules/product/product.validation.ts) | Bound product pagination |
| [validation.middleware.test.cjs](../tests/validation.middleware.test.cjs) | Extend input-validation regression coverage |
| [request-security.test.cjs](../tests/request-security.test.cjs) | Add transport checks and Express 5 HTTP tests |
| [config/.env.dev.example](../config/.env.dev.example) | Document `ALLOWED_HOSTS` and the additional use of `CORS_ORIGINS`; this file is ignored by the current Git configuration |

No dependencies were added or upgraded. Existing packages already provide Zod validation, security headers, CORS, rate limiting, cookie parsing, upload handling, file-type inspection, and image decoding.

## Validation behavior

The middleware inspects `body`, `params`, `query`, `headers`, and `cookies`, including sections omitted from a route schema. Structural inspection does not replace a schema: an omitted section does not gain field allowlists, required fields, or business-specific type validation.

For configured sections, Zod validates and transforms data. The middleware inspects the transformed output and only assigns parsed sections after all validation succeeds. Existing controllers therefore receive parsed values for those sections. Express 5 query getters remain supported through an own property defined on the request.

The change does not introduce a new typed request-data property or infer controller parameter types from route schemas. It retains the existing `RequestHandler` and `ZodType` design.

### Resource limits

| Limit | Value | Scope |
| --- | --- | --- |
| String length | 16,384 UTF-16 code units | Each inspected string, including opaque credentials |
| Array length | 1,000 elements | Each inspected array |
| Property-name length | 256 UTF-16 code units | Each inspected property name |
| Nesting depth | 64 path components | Existing per-section guard |
| Traversal budget | 20,000 entries/nodes | Existing per-section complexity guard |
| Raw query parameter count | 1,000 | Transport middleware, before route code accesses parsed query data |
| Product page number | 1,000,000 | Product listing schema |

Route schemas retain their tighter limits. Existing JSON body limits and upload limits remain in place. No URL-encoded body parser was added; the application did not have one to harden.

### XSS and legitimate input

The existing markup detector remains a defense-in-depth heuristic for non-opaque body strings, route parameters, and query strings. It inspects decoded copies for suspicious markup, executable schemes, and related patterns; it does not HTML-escape, sanitize, or rewrite stored values.

Body fields named `password`, `confirmPassword`, `currentPassword`, `newPassword`, `token`, or `idToken` bypass markup inspection. Header and cookie values also bypass it. These values still undergo structural limits and any configured schema validation. Property names remain inspected.

For example, a valid password containing `<script>` is preserved, while the same markup in an inspected plain-text field is rejected. These field-name exceptions are not a general safe-content guarantee. Rich HTML is not supported by this change, and no HTML sanitizer was installed. Frontends must use context-aware output encoding and safe URL handling.

### Unknown fields, mass assignment, and database queries

Existing strict route schemas reject unexpected fields. The middleware does not automatically convert arbitrary `z.object()` schemas into strict schemas; new body/query schemas should explicitly use `z.strictObject()` where appropriate.

Signup tests verify rejection of `role`, `isAdmin`, `permissions`, `isVerified`, `balance`, `ownerId`, and `tenantId`. Authorized administrator account-management operations that intentionally accept role changes were preserved. Authorization and explicit service-level field selection remain essential.

Rejecting operator and dotted keys provides additional NoSQL-injection protection. Existing product/category/account search code escapes regex metacharacters and constructs filters explicitly. No SQL layer or SQL sanitization was added. Validation is not a substitute for parameterized queries if SQL is introduced later.

## Transport middleware

`requestSecurity` performs the following checks:

- Rejects duplicate raw `Authorization`, `Host`, `Origin`, and `Content-Type` headers.
- Checks authorization syntax against the project's existing `user <JWT>` and `admin <JWT>` schemes. It does not verify token signatures or claims.
- Checks Host syntax and URL parseability, then applies `ALLOWED_HOSTS` when configured.
- Checks supplied Origin and Referer URLs for HTTP/HTTPS and rejects embedded credentials. Origin must be a serialized origin; literal `null` bypasses this syntax check but remains subject to CORS and cookie-origin checks.
- Checks basic Content-Type syntax. This is not an endpoint-specific media-type allowlist.
- Rejects duplicate `refreshToken` and `adminRefreshToken` cookie names in the Cookie header.
- Rejects excessive raw query parameters before parser truncation can hide them.

Header failures return a generic `400 Invalid request headers` without reflecting token/header values. Excessive query parameters return `400 Too many query parameters`.

### Refresh-cookie requests and CSRF

For methods other than GET, HEAD, and OPTIONS, requests with either parsed refresh cookie must have any supplied Origin in `CORS_ORIGINS`. A request marked `Sec-Fetch-Site: cross-site` without Origin is rejected. Rejections return `403 Untrusted cookie request origin`.

An explicitly allowed Origin can make a cross-site request. Requests without Origin and without a cross-site fetch marker remain accepted for non-browser compatibility. Existing `SameSite=Lax`, `HttpOnly`, production `Secure`, and scoped cookie paths remain important. This is origin/fetch-metadata defense in depth, not a synchronizer-token CSRF implementation; Referer is checked syntactically but is not used as a fallback CSRF allowlist.

### Configuration

```dotenv
ALLOWED_HOSTS=api.example.com,localhost:4000
CORS_ORIGINS=https://shop.example.com,http://localhost:3000
```

Host entries are comma-separated authorities without schemes or paths; include the port where used. Matching is case-insensitive. An empty `ALLOWED_HOSTS` permits any syntactically valid supplied Host, so configure it for deployment. Origin entries must match the browser's serialized Origin exactly.

No trusted-proxy configuration was changed, and this middleware does not trust forwarded Host/IP headers. Configure trusted proxies deliberately at deployment. Do not construct redirects or security-sensitive absolute URLs from unchecked request headers.

## Route usage and examples

Existing route registration remains unchanged:

```ts
router.get(
  '/list',
  validations(publicCategoryListSchema),
  categoryController.getPublicCategories,
);
```

A new route can continue using explicit schemas:

```ts
import { z } from 'zod';
import { validations } from './Middlewares/validation.middlewares';

router.post('/example', validations({
  body: z.strictObject({ name: z.string().trim().min(2).max(100) }),
}), (req, res) => {
  res.json({ name: req.body.name }); // Parsed and trimmed by the schema.
});
```

Use the appropriate relative import for the route file. Add authentication and ownership/permission middleware where the resource requires it.

| Request/input | Expected result |
| --- | --- |
| `GET /api/v1/categories/list?page=2&limit=20` | Accepted by validation; pagination becomes numeric |
| `GET /api/v1/categories/list?page=1&page=2` | Rejected: duplicate values become an array |
| `GET /api/v1/categories/list?limit=101` | Rejected by the existing category limit schema |
| `GET /api/v1/categories/list?unexpected=value` | Rejected by the strict query schema |
| Body containing `{"nested":{"$ne":null}}` | Rejected by structural inspection on routes using `validations` |
| Body containing `{"__proto__":{"polluted":true}}` | Rejected before schema parsing |
| Otherwise valid signup body with `"role":"admin"` | Rejected by the existing strict signup schema |
| `Authorization: user a.b.c extra` | Rejected by transport validation |
| `Authorization: user a.b.c` | Passes syntax only; authentication must still reject invalid signatures/claims |
| Invalid ObjectId in a route using an ID schema | Rejected by that schema |
| Oversized JSON body | Rejected by the existing route parser with HTTP 413 |

## Existing protections retained

The audit inspected existing authentication, authorization, schemas, parsers, and upload inspection. Helmet, CORS, rate limiting, cookie parsing, centralized error handling, strict business schemas, and JSON size limits were reused.

The upload system already checks size/count policies, filename safety, extensions, declared MIME type, actual file signatures, decoded image dimensions and memory budgets. It permits JPEG/PNG/WebP input and re-encodes accepted images to WebP, with server-generated storage keys and path containment checks. Upload code was not rewritten; existing upload tests were included in verification.

Some routes validate within services instead of calling `validations`. They receive the application-level transport checks, but do not automatically receive this middleware's recursive structural guards. Standalone test applications must mount `requestSecurity` explicitly if they need its behavior.

## Verification performed

These results record the implementation run; they are not a claim that tests were rerun for this documentation-only addition.

| Check | Result |
| --- | --- |
| `npm run build` | Passed |
| Focused middleware/authentication/category/upload suite | 53 passed, zero failed or skipped |
| Full suite run | 210 tests: 199 passed, one failed, 10 skipped |
| `git diff --check` | Passed; Git emitted line-ending conversion notices |
| Lint | No lint script configured |

The full-suite run occurred before the final transport-test additions and final small changes. The later focused run covered the final implementation. The full suite was not rerun after those additions.

The full-suite failure was in `tests/payment.test.cjs`, in “webhooks verify totals, persist paid once, and tolerate duplicate deliveries.” Its mock expects `filter['payment.status']` to equal `'pending'`, while the unchanged payment service uses `{ $in: ['pending', 'expired'] }`. Neither file was changed by this task. The skipped tests do not provide integration-test assurance.

Reproduce the focused checks from the repository root:

```powershell
npm run build
node --test tests/validation.middleware.test.cjs tests/request-security.test.cjs tests/upload.test.cjs tests/upload.routes.test.cjs tests/category.public.test.cjs tests/auth.cookies.test.cjs tests/auth.security.test.cjs tests/admin.security.test.cjs
```

Run the complete suite with `npm test`.

Tests cover valid and invalid bodies, strict-field rejection, mass assignment, markup payloads, credential preservation, operator/prototype keys, query coercion and duplicates, invalid IDs/cookies, malformed headers, allowed hosts/origins, oversized JSON over HTTP, traversal limits, and existing invalid-upload cases.

## Remaining limitations

- Application-issued JWT issuer/audience claims are not added or enforced by this change. Existing authentication checks signatures, expected algorithm, expiry, identity/type claims, and session state. Issuer/audience enforcement requires coordinated issuance/verification changes and a plan for existing tokens.
- Identifier validation does not prevent IDOR. Ownership and permissions must continue to be checked in authorization/service code.
- The markup heuristic can produce false positives and is not complete XSS protection. It must not be treated as an HTML sanitizer.
- Query arrays and nested query objects are rejected by `validations`, reflecting current route contracts. Future APIs needing them require an explicit policy change.
- Repeated object references are rejected even when they are acyclic; ordinary JSON cannot encode shared references, but custom schema transforms can create them.
- Non-plain transformed objects such as Dates and Buffers are not recursively inspected. Route schemas must constrain them appropriately.
- Strict schema allowlists, safe database construction, output encoding, upload inspection, token verification, and deployment configuration remain separate responsibilities.

