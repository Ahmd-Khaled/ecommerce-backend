# POST /api/v1/auth/login

Email/password login for customer accounts. This document follows the application mount, router, validation, controller, service, database lookup, password comparison, token generation, and cookie response. The source excerpts below include login's direct dependencies; unrelated endpoints and general application infrastructure are excluded. Excerpts are source fragments, not a standalone module.

## 1. Frontend flow and request contract

Send `POST /api/v1/auth/login` with `Content-Type: application/json`. This endpoint is public: no existing access token is required. The JSON body limit is **10 KB**.

```json
{
  "email": "customer@example.com",
  "password": "Password123"
}
```

| Field | Backend rules |
| --- | --- |
| email | Required string; trimmed, lowercased, maximum 254 characters, valid email format |
| password | Required string; 8–128 characters; at least one lowercase letter, uppercase letter, and digit; no trimming |
| Extra fields | Rejected; do not send rememberMe, role, or confirmPassword |

Recommended frontend sequence:

1. Validate the fields and disable duplicate submissions while the request is pending.
2. Submit JSON with `credentials: 'include'` so the browser can accept the refresh cookie across allowed origins.
3. On HTTP 200, keep the returned user, access token, and token type in application memory. Clear the password input and navigate to the intended authenticated screen.
4. Send `Authorization: user <accessToken>` on protected customer requests. The response's `tokens.tokenType` is the authorization scheme `user`, distinct from the JWT claim `tokenType: 'access'`.
5. Let the browser manage the HttpOnly refresh cookie. JavaScript cannot read it, and the JSON response does not include the refresh token.
6. After a reload or access-token expiry, use the related `POST /api/v1/auth/refresh-token` endpoint with credentials included and an empty JSON body. Coordinate concurrent refresh attempts, accept the replacement access token, and retry the protected request at most once. Return to login if refresh fails. Refresh implementation belongs to its own endpoint document.
7. Handle failures using the table below; do not automatically retry invalid credentials.

Frontend integration example (not repository source):

```js
const API_BASE = ''; // Same-origin API proxy, or your configured API origin.
let session = null;

async function login(email, password) {
  const response = await fetch(API_BASE + '/api/v1/auth/login', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body.message || 'Login failed');
    error.status = response.status;
    throw error; // UI handles HTTP failures; network failures also reject.
  }
  session = { user: body.user, ...body.tokens };
  return session.user;
}

function authorizationHeaders() {
  if (!session) throw new Error('Login required');
  return { Authorization: session.tokenType + ' ' + session.accessToken };
}
```

The CORS allowlist is `CORS_ORIGINS` (comma-separated exact origins), with credentials enabled. The refresh cookie uses `SameSite=Lax`: cross-origin and cross-site are different, and `credentials: 'include'` alone does not make this cookie work on cross-site fetches. Use a deployment compatible with same-site cookies. `NODE_ENV=production` enables Secure cookies, requiring HTTPS. Only `X-Request-Id` is explicitly exposed by CORS; cross-origin JavaScript cannot assume rate-limit headers are readable. See [cors.ts](../../src/Utils/middleware/cors.ts).

## 2. Execution map

```mermaid
sequenceDiagram
    participant F as Frontend
    participant A as app.controller.ts
    participant R as auth.routes.ts
    participant V as Validation
    participant C as AuthController.login
    participant S as AuthService.login
    participant D as UserRepository / MongoDB
    participant T as Token helpers
    F->>A: POST /api/v1/auth/login + JSON
    A->>R: authLimiter then express.json (10kb)
    R->>V: loginLimiter then validations(loginSchema)
    V->>C: Parsed and normalized req.body
    C->>S: login(data)
    S->>D: findByEmailWithPassword(email)
    D-->>S: User with password hash, or null
    S->>S: Eligibility, bcrypt compare, confirmation, frozen check
    S->>T: createLoginCredentials(user)
    T-->>S: Access JWT, refresh JWT, user scheme
    S-->>C: Safe user fields and credentials
    C->>C: Set refresh cookie and omit refresh JWT from JSON
    C-->>F: 200 + JSON + Set-Cookie + no-store
```

Errors stop this success path. Thrown errors reach `globalErrorHandler`; limiters send their own 429 response. Before the mount, the application runs request logging, CORS, Helmet, cookie parsing, and language middleware. Their general implementations are outside this endpoint's scope.

## 3. Response contract and frontend handling

HTTP 200 includes `Cache-Control: no-store` and `Set-Cookie`:

```json
{
  "success": true,
  "message": "Login successful",
  "user": {
    "id": "507f1f77bcf86cd799439011",
    "firstName": "Example",
    "lastName": "Customer",
    "username": "Example Customer",
    "email": "customer@example.com",
    "role": "user"
  },
  "tokens": {
    "accessToken": "<access JWT>",
    "tokenType": "user"
  }
}
```

| Status | Condition / message | Frontend action |
| --- | --- | --- |
| 400 | Schema failure: `Validation Error` | Check fields, password rules, and extra keys |
| 400 | Malformed JSON | Correct request serialization |
| 401 | `Invalid email or password` | Show generic credential error |
| 403 | `Please verify your email before logging in` | Open verification UI; confirmation/resend are separate endpoints |
| 403 | `Your account is currently frozen` | Explain account restriction; stop retrying |
| 403 | CORS: `Origin is not allowed` | Correct frontend origin configuration; browser may report a network/CORS failure |
| 413 | Body exceeds 10 KB | Correct payload size |
| 429 | `Too many requests. Please try again later.` | Stop submissions and show cooldown |
| 500 | Unexpected database, bcrypt, JWT configuration/signing, or cookie error | Show generic service error |

Account/validation errors normally use `{ "message": "..." }`. Rate-limit errors use `{ "status": false, "message": "Too many requests. Please try again later." }`. Do not require an error `success` flag.

With `MODE=DEV`, the global handler also exposes `stack` and, when present, `cause`. Validation causes contain a section `key` and `issues` with `message` and `path`. Production clients cannot depend on these details. The handler currently returns thrown messages even for 500 errors. Parser errors have their own messages. The controller sets `no-store` on the successful path only.

## 4. Source trace

The sections below follow execution order. Shared functions are included only where they directly support login.

### 4.1. Application mount and router

Source: [src/app.controller.ts](../../src/app.controller.ts)

```ts
  app.use('/api/v1/auth', authLimiter, express.json({ limit: '10kb' }), authRouter);
```

Source: [src/Modules/auth/auth.routes.ts](../../src/Modules/auth/auth.routes.ts)

```ts
router.post('/login', loginLimiter, validations(loginSchema), authController.login);
```

The router is created with Router() and exported as authRouter. Login has no authentication() or role-authorization middleware. The shared auth limiter runs before JSON parsing; the login limiter runs before schema validation.

### 4.2. Rate limits used by login

Source: [src/Utils/middleware/rate-limit.ts](../../src/Utils/middleware/rate-limit.ts)

```ts
const MINUTE = 60 * 1000;

// Each limiter has its own per-IP counter. Tune these defaults to actual traffic.
const createLimiter = (limit: number, windowMs = 15 * MINUTE) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: {
      status: false,
      message: 'Too many requests. Please try again later.',
    },
  });
```

Source: [src/Utils/middleware/rate-limit.ts](../../src/Utils/middleware/rate-limit.ts)

```ts
export const authLimiter = createLimiter(30);
```

Source: [src/Utils/middleware/rate-limit.ts](../../src/Utils/middleware/rate-limit.ts)

```ts
export const loginLimiter = createLimiter(10);
```

The factory imports rateLimit from express-rate-limit. Each limiter has a per-IP counter over 15 minutes: 30 for authLimiter and 10 for loginLimiter. Both successful and failed attempts count. These are shared instances: authLimiter also applies to admin routes; loginLimiter also applies to Google login/link and selected admin authentication operations. They are not independent per-URL budgets. JSON parser rejection consumes the outer budget without reaching the inner limiter. No custom persistent store is supplied.

### 4.3. Schema, field rules, DTO, and validation middleware

Source: [src/Modules/auth/auth.validation.ts](../../src/Modules/auth/auth.validation.ts)

```ts
export const loginSchema = {
  body: z.strictObject({
    email: generalFields.email,
    password: generalFields.password,
  }),
};
```

Source: [src/Middlewares/validation.fields.ts](../../src/Middlewares/validation.fields.ts)

```ts
const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password cannot exceed 128 characters')
  .regex(/[a-z]/, 'Password must contain a lowercase letter')
  .regex(/[A-Z]/, 'Password must contain an uppercase letter')
  .regex(/[0-9]/, 'Password must contain a number');
```

The following fragment is the email/password portion of generalFields; z is imported from zod.

Source: [src/Middlewares/validation.fields.ts](../../src/Middlewares/validation.fields.ts)

```ts
  email: z
    .string({ error: 'Email is required' })
    .trim()
    .toLowerCase()
    .max(254, {
      error: 'Email must not exceed 254 characters',
    })
    .pipe(
      z.email({
        error: 'Please provide a valid email address',
      }),
    ),
  password: passwordSchema,
```

Source: [src/Modules/auth/auth.dto.ts](../../src/Modules/auth/auth.dto.ts)

```ts
export type ILoginDTO = z.infer<typeof loginSchema.body>;
```

The DTO is inferred from the runtime schema. Casting req.body in the controller does not validate it; the middleware below validates first and replaces the request section with the parsed output.

Source: [src/Middlewares/validation.middlewares.ts](../../src/Middlewares/validation.middlewares.ts)

```ts
type KeyReqType = 'body' | 'params' | 'query' | 'headers' | 'cookies';
type SchemaType = Partial<Record<KeyReqType, ZodType>>;
type ValidationErrorType = Array<{
  key: KeyReqType;
  issues: Array<{ message: string; path: (string | number | symbol)[] }>;
}>;

export const validations = (schema: SchemaType): RequestHandler => {
  return (req, _res, next): void => {
    const validationErrors: ValidationErrorType = [];
    const parsedSections: Partial<Record<KeyReqType, unknown>> = {};

    for (const key of Object.keys(schema) as KeyReqType[]) {
      const sectionSchema = schema[key];
      if (!sectionSchema) continue;

      const validationResults = sectionSchema.safeParse(req[key]);

      if (!validationResults.success) {
        validationErrors.push({
          key,
          issues: validationResults.error.issues.map((issue) => ({
            message: issue.message,
            path: issue.path,
          })),
        });
      } else {
        parsedSections[key] = validationResults.data;
      }
    }

    if (validationErrors.length > 0) {
      throw new BadRequestException('Validation Error', {
        cause: validationErrors,
      });
    }

    for (const key of Object.keys(parsedSections) as KeyReqType[]) {
      // Express 5 exposes query through a getter; define an own property to
      // preserve parsed output for downstream handlers, including defaults.
      Object.defineProperty(req, key, {
        value: parsedSections[key],
        writable: true,
        enumerable: true,
        configurable: true,
      });
    }

    next();
  };
};
```

Only body is configured for login. Validation errors become HTTP 400 with message Validation Error. Normalized email reaches the service through the replaced req.body.

### 4.4. Controller

Source: [src/Modules/auth/auth.controller.ts](../../src/Modules/auth/auth.controller.ts)

```ts
  login: RequestHandler = async (req, res): Promise<void> => {
    const data = req.body as ILoginDTO;

    const result = await authService.login(data);

    const { refreshToken, ...tokens } = result.tokens;
    setRefreshTokenCookie(res, refreshToken, tokens.tokenType);
    res.setHeader('Cache-Control', 'no-store');

    res.status(200).json({
      success: true,
      ...result,
      tokens,
    });
  };
```

The route uses the exported authController singleton (new AuthController()); this method calls the authService singleton (new AuthService()). The final tokens property overrides result.tokens to omit refreshToken. Express 5 forwards rejected asynchronous route handlers to the application error handler.

### 4.5. Service

Source: [src/Modules/auth/auth.service.ts](../../src/Modules/auth/auth.service.ts)

```ts
  async login(data: ILoginDTO) {
    const { email, password } = data;

    // 1. Retrieve user including hidden password hash.
    const user = await userRepository.findByEmailWithPassword(email);

    // Use the same response for unknown email and incorrect password.
    if (!user || user.deletedAt || !Object.values(RoleEnum).includes(user.role) || !user.password) {
      throw new UnauthorizedException('Invalid email or password');
    }

    // 2. Compare submitted password with stored hash.
    const isPasswordValid = await compareHash(password, user.password);

    if (!isPasswordValid) {
      throw new UnauthorizedException('Invalid email or password');
    }

    // 3. Require email verification.
    if (!user.confirmedAt) {
      throw new ForbiddenException('Please verify your email before logging in');
    }

    // 4. Reject frozen accounts.
    if (user.freezedAt) {
      throw new ForbiddenException('Your account is currently frozen');
    }

    // 5. Generate access and refresh tokens.
    const credentials = await createLoginCredentials(user);

    // 6. Return only safe user information.
    return {
      message: 'Login successful',

      user: {
        id: user._id.toString(),
        firstName: user.firstName,
        lastName: user.lastName,
        username: user.username,
        email: user.email,
        role: user.role,
      },

      tokens: {
        accessToken: credentials.accessToken,
        refreshToken: credentials.refreshToken,
        tokenType: credentials.signatureLevel,
      },
    };
  }
```

Check order matters: missing, deleted, unsupported-role, and passwordless accounts receive the same 401 as a wrong password. A correct password is required before verification/frozen-account information is returned. If both unconfirmed and frozen, verification is reported first. Login does not register an account, send email, update last-login data, hash a new password, or write session/revocation records.

### 4.6. Repository and model dependencies

Source: [src/DB/repository/user.repository.ts](../../src/DB/repository/user.repository.ts)

```ts
class UserRepository extends DatabaseRepository<IUser, IUserVirtuals, HUserDocument> {
  constructor() {
    super(UserModel);
  }
```

Source: [src/DB/repository/user.repository.ts](../../src/DB/repository/user.repository.ts)

```ts
  async findByEmailWithPassword(email: string): Promise<HUserDocument | null> {
    return this.model
      .findOne({
        email: email.trim().toLowerCase(),
      })
      .select('+password')
      .exec() as Promise<HUserDocument | null>;
  }
```

Source: [src/DB/repository/user.repository.ts](../../src/DB/repository/user.repository.ts)

```ts
export const userRepository = new UserRepository();
```

DatabaseRepository only provides the model reference for this path; the login lookup calls Mongoose directly, not a generic repository find method.

Source: [src/DB/repository/db.repository.ts](../../src/DB/repository/db.repository.ts)

```ts
export abstract class DatabaseRepository<
  TDocument,
  TVirtuals = {},
  THydratedDocument extends HydratedDocument<TDocument> = HydratedDocument<TDocument>,
> {
  constructor(protected readonly model: Model<TDocument, {}, {}, TVirtuals, THydratedDocument>) { }
```

The lookup returns a hydrated document or null. Selecting +password includes the normally hidden hash. Account status is checked in the service rather than filtered by this query. The relevant model fragments follow; address, OTP, and save-hook implementations are omitted because login does not invoke them.

Source: [src/DB/models/user/user.interface.ts](../../src/DB/models/user/user.interface.ts)

```ts
export enum RoleEnum {
  USER = 'user',
  GUEST = 'guest',
}
```

Source: [src/DB/models/user/user.model.ts](../../src/DB/models/user/user.model.ts)

```ts
    firstName: {
      type: String,
      required: true,
      minlength: 2,
      maxlength: 30,
      trim: true,
    },

    lastName: {
      type: String,
      required: true,
      minlength: 2,
      maxlength: 30,
      trim: true,
    },
```

Source: [src/DB/models/user/user.model.ts](../../src/DB/models/user/user.model.ts)

```ts
    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      maxlength: 254,
    },

    password: {
      type: String,
      required: function (this: IUser): boolean { return !this.googleSub; },
      select: false,
    },
```

Source: [src/DB/models/user/user.model.ts](../../src/DB/models/user/user.model.ts)

```ts
    role: {
      type: String,
      enum: Object.values(RoleEnum),
      default: RoleEnum.USER,
      required: true,
    },
```

Source: [src/DB/models/user/user.model.ts](../../src/DB/models/user/user.model.ts)

```ts
    confirmedAt: {
      type: Date,
    },
```

Source: [src/DB/models/user/user.model.ts](../../src/DB/models/user/user.model.ts)

```ts
    deletedAt: { type: Date },

    freezedAt: {
      type: Date,
    },
```

Source: [src/DB/models/user/user.model.ts](../../src/DB/models/user/user.model.ts)

```ts
    tokenVersion: {
      type: Number,
      default: 0,
      min: 0,
      select: true,
    },
```

Source: [src/DB/models/user/user.model.ts](../../src/DB/models/user/user.model.ts)

```ts
const generateUsername = (firstName: string, lastName: string): string => {
  return `${firstName} ${lastName}`.trim();
};
```

Source: [src/DB/models/user/user.model.ts](../../src/DB/models/user/user.model.ts)

```ts
UserSchema.virtual('username')
  .get(function () {
    return generateUsername(this.firstName, this.lastName);
  })
```

The virtual excerpt includes only the getter used by login. Reading user.username computes the full name; its setter is not invoked. The service returns an explicit safe object instead of serializing the password-selected document. HUserDocument is the hydrated user type declared in [user.interface.ts](../../src/DB/models/user/user.interface.ts); it supplies the fields used above and the username virtual.

Source: [src/DB/models/user/user.model.ts](../../src/DB/models/user/user.model.ts)

```ts
export const UserModel: UserModelType =
  (models.User as UserModelType | undefined) ?? model<IUser, UserModelType>('User', UserSchema);
```

### 4.7. Password comparison

Source: [src/Utils/security/hash.ts](../../src/Utils/security/hash.ts)

```ts
export const compareHash = async (plaintext: string, hashedText: string): Promise<boolean> => {
  return await compare(plaintext, hashedText);
};
```

compare is imported from bcrypt. The submitted password is compared with the stored hash. generateHash and model password-save hooks are not called by login.

### 4.8. Credential generation and supporting functions

Source: [src/Utils/security/token.ts](../../src/Utils/security/token.ts)

```ts
export enum SignatureLevelEnum {
  USER = 'user',
  ADMIN = 'admin',
}

export enum TokenTypeEnum {
  ACCESS = 'access',
  REFRESH = 'refresh',
}
```

Source: [src/Utils/security/token.ts](../../src/Utils/security/token.ts)

```ts
export const generateToken = async ({
  payload,
  secret,
  options,
}: {
  payload: object;
  secret: Secret;
  options?: SignOptions;
}): Promise<string> => {
  return sign(payload, secret, options);
};
```

Source: [src/Utils/security/token.ts](../../src/Utils/security/token.ts)

```ts
export const getSignatureLevel = (role: RoleEnum = RoleEnum.USER): SignatureLevelEnum => {
  switch (role) {
    case RoleEnum.USER:
      return SignatureLevelEnum.USER;

    case RoleEnum.GUEST:
      return SignatureLevelEnum.USER;

    default:
      throw new ForbiddenException('This account is not allowed to generate login credentials');
  }
};
```

Source: [src/Utils/security/token.ts](../../src/Utils/security/token.ts)

```ts
export const getSignatures = async (
  signatureLevel: SignatureLevelEnum = SignatureLevelEnum.USER,
): Promise<{
  access_token: string;
  refresh_token: string;
}> => {
  let access_token = '';
  let refresh_token = '';

  switch (signatureLevel) {
    case SignatureLevelEnum.USER:
      access_token = process.env.ACCESS_USER_TOKEN_SECRET ?? '';
      refresh_token = process.env.REFRESH_USER_TOKEN_SECRET ?? '';
      break;

    case SignatureLevelEnum.ADMIN:
      access_token = process.env.ACCESS_ADMIN_TOKEN_SECRET ?? '';
      refresh_token = process.env.REFRESH_ADMIN_TOKEN_SECRET ?? '';
      break;
  }

  return {
    access_token,
    refresh_token,
  };
};
```

Source: [src/Utils/security/token.ts](../../src/Utils/security/token.ts)

```ts
const getTokenExpiration = (value: string | undefined, envName: string): number => {
  const expiration = Number(value);

  if (!value || !Number.isSafeInteger(expiration) || expiration <= 0) {
    throw new Error(`Invalid JWT expiration configuration: ${envName}`);
  }

  return expiration;
};
```

Source: [src/Utils/security/token.ts](../../src/Utils/security/token.ts)

```ts
export const createLoginCredentials = async (
  user: HUserDocument,
): Promise<{
  accessToken: string;
  refreshToken: string;
  signatureLevel: SignatureLevelEnum;
}> => {
  const signatureLevel = getSignatureLevel(user.role);

  const signatures = await getSignatures(signatureLevel);

  if (!signatures.access_token || !signatures.refresh_token) {
    throw new Error('JWT signing secrets are not configured');
  }

  const accessExpiresIn = getTokenExpiration(process.env.ACCESS_EXPIRES_IN, 'ACCESS_EXPIRES_IN');

  const refreshExpiresIn = getTokenExpiration(process.env.REFRESH_EXPIRES_IN, 'REFRESH_EXPIRES_IN');

  // Each token has its own unique identifier.
  const accessJti = uuid();
  const refreshJti = uuid();

  // Both tokens share the current account token version.
  const tokenVersion = user.tokenVersion ?? 0;

  const accessToken = await generateToken({
    payload: {
      _id: user._id.toString(),
      tokenVersion,
      identity: 'user',
      tokenType: TokenTypeEnum.ACCESS,
    },
    secret: signatures.access_token,
    options: {
      expiresIn: accessExpiresIn,
      jwtid: accessJti,
    },
  });

  const refreshToken = await generateToken({
    payload: {
      _id: user._id.toString(),
      tokenVersion,
      identity: 'user',
      tokenType: TokenTypeEnum.REFRESH,
    },
    secret: signatures.refresh_token,
    options: {
      expiresIn: refreshExpiresIn,
      jwtid: refreshJti,
    },
  });

  return {
    accessToken,
    refreshToken,
    signatureLevel,
  };
};
```

sign comes from jsonwebtoken; uuid is v4 from uuid. The shared signature helper contains an admin branch, but this login reaches only USER. Both user and guest roles produce the user authorization scheme.

Required configuration: ACCESS_USER_TOKEN_SECRET, REFRESH_USER_TOKEN_SECRET, ACCESS_EXPIRES_IN, REFRESH_EXPIRES_IN. Expirations must be positive safe integers in seconds; there are no fallback lifetimes. Each JWT carries _id, tokenVersion (defaulting to zero), identity=user, and its own tokenType. Signing adds iat, exp, and separate UUID jti values. No algorithm override is passed to sign. The token/revocation repository is not used during issuance; verification and revocation helpers in the same file belong to later requests.

### 4.9. Refresh cookie

Source: [src/Modules/auth/auth.cookie.ts](../../src/Modules/auth/auth.cookie.ts)

```ts
export const refreshTokenCookieName = 'refreshToken';

export const refreshTokenCookieOptions = (): CookieOptions => ({
  httpOnly: true,

  secure: process.env.NODE_ENV === 'production',

  sameSite: 'lax',

  path: '/api/v1/auth',
});

export const setRefreshTokenCookie = (res: Response, token: string, scheme: string): void => {
  // Decode only our newly issued JWT to align cookie expiry with token expiry.
  // Incoming cookies are always verified by the existing token service.
  const payload = decode(token);
  if (!payload || typeof payload === 'string' || typeof payload.exp !== 'number') {
    throw new Error('Issued refresh token has no expiration');
  }
  res.cookie(refreshTokenCookieName, `${scheme} ${token}`, {
    ...refreshTokenCookieOptions(),
    expires: new Date(payload.exp * 1000),
  });
};
```

decode is imported from jsonwebtoken and is used only on the newly issued JWT to obtain expiry. The logical cookie value is user followed by a space and the refresh JWT; Express encodes it for transport. It is HttpOnly, SameSite=Lax, scoped to /api/v1/auth, expires with the refresh JWT, and has no Domain attribute. Secure is enabled only for NODE_ENV=production. Cookie clearing belongs to other endpoints.

### 4.10. Error classes and response boundary

Source: [src/Utils/response/error.response.ts](../../src/Utils/response/error.response.ts)

```ts
export class ApplicationException extends Error {
  constructor(
    message: string,
    public statusCode: number = 400,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = this.constructor.name;
  }
}

export class BadRequestException extends ApplicationException {
  constructor(message: string, options?: ErrorOptions) {
    super(message, 400, options);
  }
}
```

Source: [src/Utils/response/error.response.ts](../../src/Utils/response/error.response.ts)

```ts
export class UnauthorizedException extends ApplicationException {
  constructor(message: string, options?: ErrorOptions) {
    super(message, 401, options);
  }
}
export class ForbiddenException extends ApplicationException {
  constructor(message: string, options?: ErrorOptions) {
    super(message, 403, options);
  }
}
```

The application registers app.use(globalErrorHandler) after its routers. The following is its response-producing fragment; the preceding shared logging code records error metadata without changing this response shape.

Source: [src/Utils/response/error.response.ts](../../src/Utils/response/error.response.ts)

```ts
  if (res.headersSent) return next(err);
  return res.status(err.statusCode || 500).json({
    message: err.message || 'Something went wrong',
    stack: process.env.MODE === 'DEV' ? err.stack : undefined,
    cause: process.env.MODE === 'DEV' ? err.cause : undefined,
  });
```

## 5. Verification references and scope

The direct chain is covered above: application mount ? limiters ? JSON parser ? router ? schema/validation/DTO ? controller ? service ? repository/model ? bcrypt ? credential helpers ? cookie helper ? response/error handler.

[auth.cookies.test.cjs](../../tests/auth.cookies.test.cjs) checks controller cookie behavior for user and guest, refresh-token omission from JSON, CORS, and no-store, alongside later lifecycle operations. It mocks authService.login, so it does not prove the real email/password database checks.

[authentication.middlewares.ts](../../src/Middlewares/authentication.middlewares.ts) and decodedToken in [token.ts](../../src/Utils/security/token.ts) consume access tokens on later protected requests. Neither executes on login itself. Google, admin, registration, email confirmation, password reset, refresh, and logout implementations belong in separate endpoint documents.

Documentation checked against local source excerpts. Application behavior was not changed; runtime tests were not run for this documentation-only change.
