import type { RequestHandler } from 'express';
import { BadRequestException } from '../Utils/response/error.response';
import type { ZodType } from 'zod';

type KeyReqType = 'body' | 'params' | 'query' | 'headers' | 'cookies';
type SchemaType = Partial<Record<KeyReqType, ZodType>>;
type ValidationErrorType = Array<{
  key: KeyReqType;
  issues: Array<{ message: string; path: (string | number | symbol)[] }>;
}>;

const requestSections: KeyReqType[] = ['body', 'params', 'query', 'headers', 'cookies'];
const opaqueFields = new Set(['password', 'confirmPassword', 'currentPassword', 'newPassword', 'token', 'idToken']);
const unsafeKeys = new Set(['__proto__', 'prototype', 'constructor']);

// Defense in depth for this plain-text API, NOT an HTML sanitizer. Rendering
// still requires context-aware output encoding and URL scheme allowlists.
// Decode inspection copies only: never change passwords, tokens or stored text.
const containsUnsafeMarkup = (input: string): boolean => {
  const entities: Record<string, string> = {
    lt: '<', gt: '>', amp: '&', quot: '"', apos: "'",
    colon: ':', tab: '\t', newline: '\n', sol: '/', equals: '=',
  };
  let value = input;
  for (let round = 0; round < 8; round++) {
    const compact = value.replace(/[\u0000-\u0020\u007f]/g, '');
    if (/<\/?[a-z!?]/i.test(compact)
      || /(?:javascript|vbscript|data):/i.test(compact)
      || /(?:^|[\s"'`;])on[a-z]+\s*=/i.test(value)
      || /(?:expression\s*\(|@import\b|-moz-binding\s*:)/i.test(value)) return true;

    const decoded = value
      .replace(/%([0-9a-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/&#(x[0-9a-f]+|[0-9]+);?/gi, (_, code: string) => {
        const point = code[0]?.toLowerCase() === 'x'
          ? parseInt(code.slice(1), 16) : parseInt(code, 10);
        return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : '\ufffd';
      })
      .replace(/&(lt|gt|amp|quot|apos|colon|tab|newline|sol|equals);/gi,
        (_, name: string) => entities[name.toLowerCase()]!);
    if (decoded === value) return false;
    value = decoded;
  }
  // Fail closed for excessive encoding layers rather than scan indefinitely.
  return true;
};

const inspectSection = (value: unknown, section: KeyReqType): ValidationErrorType[number]['issues'] => {
  const pending: Array<{ value: unknown; path: (string | number)[] }> = [{ value, path: [] }];
  const seen = new WeakSet<object>();
  let visited = 0;
  while (pending.length) {
    const current = pending.pop()!;
    if (++visited > 20_000 || current.path.length > 64) {
      return [{ message: 'Request section is too complex', path: [] }];
    }
    if (typeof current.value === 'string') {
      if (current.value.length > 16_384) return [{ message: 'String is too long', path: current.path }];
      const field = current.path.at(-1);
      if (section !== 'headers' && section !== 'cookies'
        && !(section === 'body' && typeof field === 'string' && opaqueFields.has(field))
        && containsUnsafeMarkup(current.value)) {
        return [{ message: 'Potentially unsafe markup or executable content', path: current.path }];
      }
    } else if (current.value && typeof current.value === 'object') {
      if (seen.has(current.value)) return [{ message: 'Repeated object reference', path: current.path }];
      seen.add(current.value);
      if (Array.isArray(current.value) && current.value.length > 1000)
        return [{ message: 'Array is too large', path: current.path }];
      // Zod can produce Dates, Buffers and other non-JSON values.
      const prototype = Object.getPrototypeOf(current.value);
      if (!Array.isArray(current.value) && prototype !== Object.prototype && prototype !== null) continue;
      const entries = Object.entries(current.value);
      if (entries.length + pending.length + visited > 20_000) {
        return [{ message: 'Request section is too complex', path: [] }];
      }
      for (const [key, child] of entries) {
        if (key.length > 256 || unsafeKeys.has(key) || key.startsWith('$') || key.includes('.') || containsUnsafeMarkup(key)) {
          // Do not reflect attacker-controlled property names in errors.
          return [{ message: 'Unsafe property name', path: current.path }];
        }
        pending.push({ value: child, path: [...current.path, Array.isArray(current.value) ? Number(key) : key] });
      }
    }
  }
  return [];
};

export const validations = (schema: SchemaType): RequestHandler => {
  return (req, _res, next): void => {
    const validationErrors: ValidationErrorType = [];
    const parsedSections: Partial<Record<KeyReqType, unknown>> = {};

    // Inspect even sections omitted from the route's schema, before Zod strips
    // unknown properties or applies transformations.
    for (const key of requestSections) {
      const issues = inspectSection(req[key], key);
      if (issues.length) validationErrors.push({ key, issues });
    }
    // Scalar query APIs must reject repeated parameters before numeric coercion.
    // No current route accepts query arrays or nested filter objects.
    if (req.query && Object.values(req.query).some(value => typeof value === 'object' && value !== null)) {
      validationErrors.push({ key: 'query', issues: [{ message: 'Query parameters must be scalar values', path: [] }] });
    }
    if (validationErrors.length) {
      throw new BadRequestException('Validation Error', { cause: validationErrors });
    }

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
        const issues = inspectSection(validationResults.data, key);
        if (issues.length) validationErrors.push({ key, issues });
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
