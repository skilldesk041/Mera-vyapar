const SENSITIVE_KEYS = new Set([
  "password",
  "password_hash",
  "passcode",
  "pin",
  "secret",
  "token",
  "idtoken",
  "id_token",
  "access_token",
  "refresh_token",
  "private_key",
  "bank_account_number",
  "razorpay_key_secret",
  "webhook_secret",
  "authorization",
  "cookie",
  "set-cookie",
  "x-razorpay-signature",
  "cvv",
  "card_number",
]);

function isSensitiveKey(key: string): boolean {
  const lower = key.toLowerCase();
  if (SENSITIVE_KEYS.has(lower)) return true;
  return (
    lower.includes("password") ||
    lower.includes("secret") ||
    lower.includes("private_key") ||
    lower.includes("token") ||
    lower.includes("authorization")
  );
}

/**
 * Recursively redacts sensitive keys from objects and arrays without mutating inputs.
 */
export function redactSensitiveData<T>(value: T, depth = 0): T {
  if (depth > 8 || value === null || value === undefined) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveData(item, depth + 1)) as unknown as T;
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (isSensitiveKey(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = redactSensitiveData(v, depth + 1);
      }
    }
    return out as T;
  }
  return value;
}

/**
 * Redacts sensitive header entries from a Headers object or plain record.
 */
export function sanitizeHeaders(
  headers: Headers | Record<string, string | undefined>
): Record<string, string> {
  const result: Record<string, string> = {};
  if (headers instanceof Headers) {
    headers.forEach((val, key) => {
      result[key] = isSensitiveKey(key) ? "[REDACTED]" : val;
    });
  } else {
    for (const [key, val] of Object.entries(headers)) {
      if (val !== undefined) {
        result[key] = isSensitiveKey(key) ? "[REDACTED]" : val;
      }
    }
  }
  return result;
}
