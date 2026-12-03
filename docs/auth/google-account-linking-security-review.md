# Google account linking security review

Date: 2026-12-03

Scope: `POST /google/link`. Changes preserve the request body (`idToken`, `currentPassword`), success response, and explicit account-linking policy. Unrelated changes already present in the workspace were left intact.

## Findings and changes

### Database identity uniqueness

The user schema already declared a unique partial index on `{ googleSub: 1 }` with `partialFilterExpression: { googleSub: { $type: 'string' } }`. This excludes missing and `null` values while preventing two users from storing the same string identity. A schema declaration alone did not prove that MongoDB enforced it.

- Added `src/DB/google-identity-index.ts` to create the targeted index and inspect MongoDB's actual index list to verify its key, uniqueness, and partial filter.
- Called this helper during database startup in `src/DB/connection.ts`, before startup proceeds.
- Added `scripts/google-identity-index.cjs` for explicit deployment verification.
- Successfully ran the helper against the configured database and verified the actual unique partial index.
- No user records or unrelated indexes are removed by this helper. It does not use `syncIndexes`.

### Password proof and atomic linking

Previously, an already-linked identity returned success before the atomic update. The update also only accepted missing `googleSub` values, excluding legacy `null` values, and lacked deletion and role guards.

Changes in `src/Modules/auth/auth.service.ts`, `src/Modules/auth/auth.controller.ts`, and `src/DB/repository/user.repository.ts`:

- Require current-password comparison for every request, including repeat links. Passwordless accounts cannot use this endpoint without first establishing a password through the existing account flow.
- Pass the authenticated user's token-version snapshot from the controller and compare it with the freshly loaded account before linking.
- Route repeat links through the same atomic update as new links.
- Accept a missing or `null` identity, or the requested identity itself. A different existing identity remains a conflict.
- Match the account ID, password hash, token version, role, and local email in the update predicate.
- Require a confirmed, non-frozen, non-deleted account at update time.
- Update only `googleSub` explicitly; Mongoose may also update its timestamp field.
- Translate duplicate-key errors into the existing conflict response. A failed state predicate returns an account-changed conflict.

Concurrent requests linking the same identity to the same unchanged account can succeed idempotently. Competing accounts cannot claim the same identity because MongoDB enforces uniqueness. Password, session-version, and account-state changes between the read and update prevent the stale update from succeeding.

### Email ownership and account-merging policy

Linking remains an explicit action authorized by local password proof and a valid Google identity token. Google email is not used to select a local account, replace its email, or merge accounts.

- A different Google email is permitted when it does not already belong to another local account.
- For a new link, a Google email belonging to another local account produces a conflict.
- Existing links are identified by Google `sub`, including when Google's email changes. Repeat links do not rerun the email-owner conflict check, but still require password proof and atomic account-state validation.
- Automatic merging on Google login remains prohibited.

Google's `email_verified` claim is not always proof of current ownership of a third-party email address. Local password proof is therefore retained regardless of the email domain. See [Google's ID token verification guidance](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token).

### Google ID token validation and storage

`src/Modules/auth/auth.google.ts` continues to use `google-auth-library` with the configured `GOOGLE_CLIENT_ID` audience. The library validates the signature, issuer, audience, and token timing. The application additionally checks expiry, requires `email_verified === true`, and fails closed when configuration is absent.

Added runtime type and content checks for `sub` and email, rejecting non-string values, blank identities, and malformed email values. Existing length limits remain in place.

The link operation persists the verified `sub`, never the raw ID token. Invalid-token errors do not include the submitted token.

## Tests added or updated

`tests/auth.google.test.cjs` covers:

- Guarded updates for missing, `null`, and already-linked identities.
- Exact atomic predicate fields and the identity-only explicit update payload.
- Email conflicts, stale authenticated token versions, invalid tokens, deleted and unconfirmed accounts, and missing passwords.
- Incorrect passwords and account changes during repeat linking.
- Explicit linking with a different third-party Google email without changing local email.
- Index verification failing closed when the database does not report the required index.
- Malformed identity claims.

Existing tests continue to cover duplicate-key conflicts, frozen accounts, different preexisting identities, verifier failures, and protected HTTP routing.

`tests/auth.google.integration.test.cjs` now also exercises actual MongoDB index metadata, multiple missing/null identities, competing accounts claiming one identity, concurrent idempotent retries, and stale updates after password, token-version, deletion, freezing, confirmation, role, or email changes.

The existing registration-race test was retained. Test database names were shortened to satisfy the configured cluster's 38-byte limit, and cleanup now disconnects even if dropping the temporary database fails. Integration tests use separate generated databases and remove those databases afterward.

## Validation results

| Check | Result |
| --- | --- |
| Actual configured database index | Unique partial `googleSub` index verified successfully |
| Google unit tests after final additions | 42 passed |
| Real-MongoDB Google integration tests | Both passed, including registration and linking races |
| Focused authentication run before the final six unit-test additions | 47 passed; two database tests skipped in that run, then executed separately against MongoDB |
| Full suite at the time of execution | 188 passed, 10 skipped, one failed |
| TypeScript build | Passed, including final build |
| `git diff --check` | Passed |
| Lint | Could not run: no lint script or lint configuration is provided |

The full-suite failure was outside the changed linking flow: `tests/payment.test.cjs` expected payment status `pending`, while the webhook implementation supplied `{ $in: ['pending', 'expired'] }`. No payment code was changed. The full suite was run before the final six Google unit tests were added; those additions were subsequently verified in the 42-test Google run.

## Running verification again

Build and run focused tests:

```powershell
npm run build
node --test tests/auth.google*.test.cjs tests/auth.security.test.cjs tests/auth.reset-race.test.cjs tests/auth.cookies.test.cjs
```

Set `MONGO_TEST_URI` in the environment to enable the database integration tests. The supplied database user must be allowed to create and drop the generated temporary test databases.

To provision and verify the deployment index, supply `MONGO_URI` in the environment and run:

```powershell
npm run build
node scripts/google-identity-index.cjs
```

The script does not automatically load development environment files or print database credentials. It can create the targeted index; it is not a read-only audit.

## Remaining risks and operational considerations

- Legacy duplicate string identities or an incompatible existing index cause index provisioning, and therefore application startup, to fail. Operators must investigate and repair these explicitly; no automatic account merging or data deletion is attempted.
- Startup requires permission to create and inspect the index. Index creation on a large collection may delay startup.
- The new-link email-owner check is a separate read, not a cross-document transaction. A concurrent email assignment can change that observation. The unique Google identity index and identity-based login remain the security boundary; linking does not transfer or merge the other account.
- The separate Google signup flow still treats `email_verified` as sufficient to confirm a new account, including third-party addresses. That existing behavior was not changed in this linking-focused patch and merits a separate ownership-policy review.
- No live Google-issued token was submitted during testing. Token-failure scenarios use verifier mocks; validation responsibilities were also checked against the installed Google library and official guidance.
- The unrelated payment assertion failure and missing lint setup remain unresolved.
