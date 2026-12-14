# API exports

Generated from the current backend implementation on 2026-12-14.

Import `postman-collection.json` and `environment.json` into Postman, or import `openapi.json` into Apidog/Postman. Set `baseUrl` to the server origin, without `/api/v1`. Replace example IDs with existing records. Tokens and the Stripe signature are intentionally empty. Customer/admin login and refresh requests save access tokens automatically; retain the cookie jar for refresh/logout. Upload requests require selecting local image files.

## Coverage

112 explicit Express method/path endpoints discovered and documented; none omitted or duplicated. The six customer-management operations have two registered prefixes, so both sets of URLs are included. Implicit Express HEAD handling, CORS OPTIONS responses, and the unmatched-route 404 handler are not counted as separately registered endpoints. No explicit PUT routes exist.

| Module | Endpoints |
| --- | ---: |
| Authentication | 15 |
| Admin | 13 |
| Customers | 12 |
| Products | 8 |
| Categories | 12 |
| Addresses | 5 |
| Wishlist | 4 |
| Cart | 7 |
| Orders | 7 |
| Payments | 3 |
| Reviews | 10 |
| Banners | 6 |
| Home | 2 |
| Dashboard | 3 |
| System Logs | 3 |
| Media | 1 |
| Diagnostics | 1 |
| **Total** | **112** |

## Authentication

- Admin: `Authorization: admin <JWT>`; role `admin` or `super-admin`, with operation-specific restrictions.
- Customer: `Authorization: user <accessToken>`; role `user`, with `guest` also accepted by unrestricted identity/address handlers.
- Public and optionally authenticated catalog endpoints have explicit security settings.
- Refresh cookies: `refreshToken` and `adminRefreshToken`, including the `user ` or `admin ` prefix in the cookie value. Refresh tokens are not returned in JSON.
- Stripe webhooks: `Stripe-Signature` over the exact raw request body.

## Verification

- TypeScript build passed.
- Compared all 112 exports against the loaded Express router stacks and source application mounts.
- Validated the collection against the official Postman Collection v2.1 JSON Schema.
- Validated OpenAPI 3.1 with Swagger Parser.
- Validated 49 body examples and 120 individual query examples against actual Zod validators. Query examples are checked individually because some optional filters are mutually exclusive.
- Validated 906 response examples against their documented JSON Schemas.
- Checked path parameters, unique operation IDs, security scheme references, internal schema references, and all 22 environment-variable references.

These checks do not make database writes, send emails, contact Stripe, or run authenticated HTTP workflows. Examples describe shapes and constraints; they are not seeded records. Schema-valid bodies may still fail business rules without matching database/provider state. Error catalogues explicitly identify module/shared-middleware errors whose applicability depends on request state. Development validation examples show `cause`; the actual development handler also normally includes a stack trace.

## Implementation details requiring attention

- `GET /api/v1/products/:productId`: accepts optional admin authentication but still fetches only active products.
- `GET /api/v1/products/category/:categoryId`: accepts optional customer authentication but does not add `isFavorited`.
- `POST /api/v1/auth/test-revoke`: registered, but returns 404 unless `MODE=DEV` and `NODE_ENV` is not `production`.
- `POST /api/v1/payments/webhook`: use a real signed Stripe delivery or Stripe CLI; an illustrative body and empty signature cannot reproduce a successful provider flow.

The first two are documented implementation quirks to review if different behavior was intended. No endpoint was left undocumented. Environment-dependent limits, signed cursors, current stock/prices, and provider state remain runtime prerequisites.

## Regeneration

Run `npm run build`, then `node docs/api-exports/generate.cjs`. The generator reads compiled validators and source registrations without loading `.env.dev` or starting the application.

For independent verification, install temporary validator dependencies as described at the top of `verify.cjs`, then run `node docs/api-exports/verify.cjs`. Validation dependencies are installed outside the project; package manifests and lockfiles are unchanged.
