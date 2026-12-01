# API Endpoints

This document lists the HTTP endpoints currently registered by the application. Base paths are included. `{name}` denotes a path parameter. Authentication notes reflect the middleware applied in the route definitions.

## Health and media

| Method | Endpoint | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/test` | Public | Test endpoint |
| GET | `/media/{module}/{ownerId}/{folder}/{filename}` | Public | Serve stored media |

## Authentication — `/api/v1/auth`

| Method | Endpoint | Access |
| --- | --- | --- |
| POST | `/api/v1/auth/google` | Public |
| POST | `/api/v1/auth/google/link` | Authenticated user |
| POST | `/api/v1/auth/register` | Public |
| POST | `/api/v1/auth/confirm-email` | Public |
| POST | `/api/v1/auth/resend-confirm-email` | Public |
| POST | [`/api/v1/auth/login`](api-v1-auth_login.md) | Public |
| POST | `/api/v1/auth/test-revoke` | Development only; authenticated |
| POST | `/api/v1/auth/logout` | Authenticated user |
| POST | `/api/v1/auth/logout-all` | Authenticated user |
| POST | `/api/v1/auth/refresh-token` | Refresh token validation |
| GET | `/api/v1/auth/profile` | Authenticated user |
| PATCH | `/api/v1/auth/profile` | Authenticated user |
| PATCH | `/api/v1/auth/change-password` | Authenticated user |
| PATCH | `/api/v1/auth/forgot-password` | Public |
| PATCH | `/api/v1/auth/reset-password` | Public |

## Admin — `/api/v1/admin`

### Admin authentication and profile

| Method | Endpoint | Access |
| --- | --- | --- |
| POST | `/api/v1/admin/auth/login` | Public |
| POST | `/api/v1/admin/auth/refresh-token` | Public; refresh token validation |
| POST | `/api/v1/admin/auth/logout` | Authenticated admin |
| POST | `/api/v1/admin/auth/logout-all` | Authenticated admin |
| GET | `/api/v1/admin/auth/profile` | Authenticated admin |
| PATCH | `/api/v1/admin/auth/profile` | Authenticated admin |
| PATCH | `/api/v1/admin/auth/change-password` | Authenticated admin |

### Admin user management

| Method | Endpoint | Access |
| --- | --- | --- |
| GET | `/api/v1/admin/users` | User-management authorization |
| POST | `/api/v1/admin/users` | User-management authorization |
| GET | `/api/v1/admin/users/{id}` | User-management authorization |
| PATCH | `/api/v1/admin/users/{id}` | User-management authorization |
| PATCH | `/api/v1/admin/users/{id}/status` | User-management authorization |
| DELETE | `/api/v1/admin/users/{id}` | User-management authorization |

### Admin review moderation

| Method | Endpoint | Access |
| --- | --- | --- |
| GET | `/api/v1/admin/reviews/settings` | Admin |
| PATCH | `/api/v1/admin/reviews/settings` | Admin |
| GET | `/api/v1/admin/reviews` | Admin |
| PATCH | `/api/v1/admin/reviews/{reviewId}/state` | Admin |
| PATCH | `/api/v1/admin/reviews/{reviewId}/restore` | Super admin |

### Admin account management

| Method | Endpoint | Access |
| --- | --- | --- |
| GET | `/api/v1/admin` | Super admin |
| POST | `/api/v1/admin` | Super admin |
| GET | `/api/v1/admin/{id}` | Super admin |
| PATCH | `/api/v1/admin/{id}` | Super admin |
| PATCH | `/api/v1/admin/{id}/status` | Super admin |
| DELETE | `/api/v1/admin/{id}` | Super admin |

### System logs — `/api/v1/admin/system-logs`

| Method | Endpoint | Access |
| --- | --- | --- |
| GET | `/api/v1/admin/system-logs` | Super admin |
| GET | `/api/v1/admin/system-logs/statistics` | Super admin |
| GET | `/api/v1/admin/system-logs/{logId}` | Super admin |

## Products and reviews — `/api/v1/products`

| Method | Endpoint | Access |
| --- | --- | --- |
| GET | `/api/v1/products/list` | Public; optional customer authentication |
| GET | `/api/v1/products/slug/{slug}` | Public; optional customer authentication |
| GET | `/api/v1/products/category/{categoryId}` | Public; optional customer authentication |
| GET | `/api/v1/products/{productId}` | Public; optional customer or admin authentication |
| GET | `/api/v1/products` | Admin |
| POST | `/api/v1/products` | Admin |
| PATCH | `/api/v1/products/{productId}` | Admin |
| DELETE | `/api/v1/products/{productId}` | Admin |
| GET | `/api/v1/products/reviews/me` | Authenticated customer |
| PATCH | `/api/v1/products/reviews/me/{reviewId}` | Authenticated customer |
| DELETE | `/api/v1/products/reviews/me/{reviewId}` | Authenticated customer |
| GET | `/api/v1/products/{productId}/reviews` | Public |
| POST | `/api/v1/products/{productId}/reviews` | Authenticated customer |

## Categories — `/api/v1/categories`

| Method | Endpoint | Access |
| --- | --- | --- |
| GET | `/api/v1/categories/list` | Public |
| GET | `/api/v1/categories/active` | Public |
| GET | `/api/v1/categories/root` | Public |
| GET | `/api/v1/categories/tree` | Public |
| GET | `/api/v1/categories/slug/{slug}` | Public |
| GET | `/api/v1/categories/{categoryId}/children` | Public |
| GET | `/api/v1/categories/{categoryId}/tree` | Public |
| GET | `/api/v1/categories` | Admin |
| GET | `/api/v1/categories/{categoryId}` | Admin |
| POST | `/api/v1/categories` | Admin |
| PATCH | `/api/v1/categories/{categoryId}` | Admin |
| DELETE | `/api/v1/categories/{categoryId}` | Admin |

## Banners — `/api/v1/banners`

| Method | Endpoint | Access |
| --- | --- | --- |
| GET | `/api/v1/banners/list` | Public |
| GET | `/api/v1/banners` | Admin listing |
| GET | `/api/v1/banners/{bannerId}` | Admin |
| POST | `/api/v1/banners` | Admin |
| PATCH | `/api/v1/banners/{bannerId}` | Admin |
| DELETE | `/api/v1/banners/{bannerId}` | Admin |

## Home and dashboard

| Method | Endpoint | Access |
| --- | --- | --- |
| GET | `/api/v1/home` | Public |
| GET | `/api/v1/home/products` | Public |
| GET | `/api/v1/dashboard/overview` | Dashboard authorization (see middleware/controller) |
| GET | `/api/v1/dashboard/sales` | Dashboard authorization (see middleware/controller) |
| GET | `/api/v1/dashboard/top-products` | Dashboard authorization (see middleware/controller) |

## Addresses — `/api/v1/addresses`

All routes require authentication.

| Method | Endpoint |
| --- | --- |
| GET | `/api/v1/addresses` |
| POST | `/api/v1/addresses` |
| PATCH | `/api/v1/addresses/{addressId}` |
| PATCH | `/api/v1/addresses/{addressId}/default` |
| DELETE | `/api/v1/addresses/{addressId}` |

## Cart — `/api/v1/cart`

All routes require an authenticated customer.

| Method | Endpoint |
| --- | --- |
| GET | `/api/v1/cart` |
| POST | `/api/v1/cart/items` |
| PATCH | `/api/v1/cart/items/{productId}` |
| PATCH | `/api/v1/cart/items/{productId}/increase` |
| PATCH | `/api/v1/cart/items/{productId}/decrease` |
| DELETE | `/api/v1/cart/items/{productId}` |
| DELETE | `/api/v1/cart/clear` |

## Wishlist — `/api/v1/wishlist`

All routes require an authenticated customer.

| Method | Endpoint |
| --- | --- |
| GET | `/api/v1/wishlist` |
| POST | `/api/v1/wishlist/items` |
| GET | `/api/v1/wishlist/items/{productId}` |
| DELETE | `/api/v1/wishlist/items/{productId}` |

## Orders — `/api/v1/orders`

| Method | Endpoint | Access |
| --- | --- | --- |
| POST | `/api/v1/orders/checkout` | Authenticated customer |
| GET | `/api/v1/orders` | Authenticated customer |
| GET | `/api/v1/orders/{orderId}` | Authenticated customer |
| PATCH | `/api/v1/orders/{orderId}/cancel` | Authenticated customer |
| GET | `/api/v1/orders/admin` | Admin |
| GET | `/api/v1/orders/admin/{orderId}` | Admin |
| PATCH | `/api/v1/orders/admin/{orderId}/status` | Admin |

## Payments — `/api/v1/payments`

| Method | Endpoint | Access |
| --- | --- | --- |
| POST | `/api/v1/payments/webhook` | Payment provider webhook |
| POST | `/api/v1/payments/checkout` | As implemented by payment controller |
| GET | `/api/v1/payments/orders/{orderId}` | As implemented by payment controller |

## Notes

- Admin, customer, and public labels summarize route middleware; business-level authorization may add further restrictions.
- `GET /api/v1/products/{productId}` is registered before product administration middleware and uses optional authentication.
- The admin review router is mounted at `/api/v1/admin/reviews`.
- No HTTP method/path is inferred for mounted routers unless it is registered in the source route files.
