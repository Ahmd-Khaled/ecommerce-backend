// Use the route's upload policy to convert fields and report invalid input.
import { BadRequestException } from '../Utils/response/error.response';
import type { UploadPolicy } from '../Utils/storage/storage.types';

// Convert multipart text fields in place, leaving fields without a conversion rule as strings.
export function convertMultipart(body: Record<string, unknown>, policy: UploadPolicy) {
  for (const [key, value] of Object.entries(body)) {
    // Require a single string per field and an alphanumeric name starting with a letter.
    if (!/^[a-zA-Z][a-zA-Z0-9]*$/.test(key) || typeof value !== 'string')
      throw new BadRequestException('Duplicate or invalid form field');

    // Handle the literal 'null' before other conversions for fields that allow null.
    if (policy.nullable?.includes(key) && value === 'null') body[key] = null;
    else if (policy.numbers?.includes(key)) {
      // Accept finite decimal numbers without leading zeros or exponent notation.
      if (!/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value) || !Number.isFinite(Number(value)))
        throw new BadRequestException(`Invalid number: ${key}`);
      body[key] = Number(value);
    } else if (policy.booleans?.includes(key)) {
      // Accept only lowercase boolean literals so 'false' converts to false.
      if (value !== 'true' && value !== 'false')
        throw new BadRequestException(`Invalid boolean: ${key}`);
      body[key] = value === 'true';
    } else if (policy.json?.includes(key)) {
      // Parse JSON only for fields explicitly listed in the upload policy.
      try {
        body[key] = JSON.parse(value);
      } catch {
        // Identify the malformed field without exposing the parser's error details.
        throw new BadRequestException(`Invalid JSON: ${key}`);
      }
    }
  }
}
