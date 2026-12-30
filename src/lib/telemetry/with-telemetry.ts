import { FirestoreUnavailableError } from "../firestore-sync";
import { randomUUID, createHash } from "node:crypto";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import {
  runWithTelemetryContext,
  type RequestTelemetryContext,
} from "./context";
import { enqueueRequestTrace, recordSecurityIncident } from "./collector";

type RouteHandler<TArgs extends unknown[] = unknown[]> = (
  req: NextRequest,
  ...args: TArgs
) => Promise<Response> | Response;

export interface TelemetryOptions {
  endpoint?: string;
}

function extractClientIp(req: NextRequest): string | undefined {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0]?.trim();
  return req.headers.get("x-real-ip") ?? undefined;
}

function parseDeviceInfo(ua: string | undefined, explicitDeviceId: string | null, ip?: string) {
  const s = (ua || "").toLowerCase();
  let deviceCategory = "desktop";
  if (/ipad|tablet|playbook|silk/.test(s) || (/android/.test(s) && !/mobile/.test(s))) {
    deviceCategory = "tablet";
  } else if (/mobile|iphone|ipod|android|blackberry|iemobile|opera mini/.test(s)) {
    deviceCategory = "mobile";
  }

  let osName = "Other";
  if (/android/.test(s)) osName = "Android";
  else if (/iphone|ipad|ipod/.test(s)) osName = "iOS";
  else if (/windows/.test(s)) osName = "Windows";
  else if (/mac os x|macintosh/.test(s)) osName = "macOS";
  else if (/linux/.test(s)) osName = "Linux";

  let browserName = "Other";
  if (/edg\//.test(s)) browserName = "Edge";
  else if (/chrome\//.test(s) && !/edg\//.test(s)) browserName = "Chrome";
  else if (/safari\//.test(s) && !/chrome\//.test(s)) browserName = "Safari";
  else if (/firefox\//.test(s)) browserName = "Firefox";

  const deviceId =
    explicitDeviceId ||
    `dev_${createHash("sha256").update(`${ip || "unknown"}|${ua || "unknown"}`).digest("hex").slice(0, 16)}`;

  return { deviceId, deviceCategory, osName, browserName };
}

export function withTelemetry<TArgs extends unknown[]>(
  handler: RouteHandler<TArgs>,
  options?: TelemetryOptions
): RouteHandler<TArgs> {
  return async (req: NextRequest, ...args: TArgs): Promise<Response> => {
    const startedAtMs = performance.now();
    const requestId = req.headers.get("x-request-id") || `req_${randomUUID()}`;
    const traceId = req.headers.get("x-trace-id") || `trc_${randomUUID()}`;
    const parentSpanId = req.headers.get("x-span-id") || undefined;
    const spanId = `spn_${randomUUID().slice(0, 12)}`;
    const endpoint = options?.endpoint || req.nextUrl?.pathname || new URL(req.url).pathname;
    const originIp = extractClientIp(req);
    const userAgent = req.headers.get("user-agent") ?? undefined;
    const dev = parseDeviceInfo(userAgent, req.headers.get("x-device-id"), originIp);

    const ctx: RequestTelemetryContext = {
      requestId,
      traceId,
      parentSpanId,
      spanId,
      endpoint,
      method: req.method,
      startedAtMs,
      dbReads: 0,
      dbWrites: 0,
      dbDeletes: 0,
      dbErrors: 0,
      dbDurationMs: 0,
      slowQueries: [],
      externalCalls: [],
      bgTasks: [],
      errors: [],
    };

    let statusCode = 500;
    let responseSizeBytes = 0;
    let errorClass: string | undefined;
    let errorMessage: string | undefined;

    try {
      const response = await runWithTelemetryContext(ctx, () => handler(req, ...args));
      statusCode = response.status;

      const contentLength = response.headers.get("content-length");
      if (contentLength && !Number.isNaN(Number(contentLength))) {
        responseSizeBytes = Number(contentLength);
      }

      if (statusCode === 401 || statusCode === 403) {
        ctx.authzResult = ctx.authzResult ?? "denied";
      } else if (statusCode === 429) {
        ctx.rateLimitResult = "limited";
        recordSecurityIncident({
          severity: "medium",
          category: "rate_limit_violation",
          title: `Rate limit exceeded on ${endpoint}`,
          detectionReason: `HTTP 429 returned for ${req.method} ${endpoint}`,
          businessId: ctx.businessId,
          userId: ctx.userId,
          originIp,
          relatedRequestIds: [requestId],
        });
      }

      try {
        response.headers.set("X-Request-Id", requestId);
        response.headers.set("X-Trace-Id", traceId);
      } catch {
        // Ignore immutable headers if any
      }

      return response;
    } catch (err) {
      statusCode = err instanceof FirestoreUnavailableError ? 503 : 500;
      errorClass = err instanceof Error ? err.name : "UnhandledError";
      errorMessage = err instanceof Error ? err.message : String(err);
      ctx.errors.push(errorMessage);
      return NextResponse.json(
        { error: statusCode === 503 ? "Database temporarily unavailable" : "Internal server error", requestId },
        { status: statusCode, headers: { "X-Request-Id": requestId, "X-Trace-Id": traceId } }
      );
    } finally {
      const durationMs = performance.now() - startedAtMs;
      enqueueRequestTrace({
        id: `rt_${randomUUID()}`,
        requestId,
        traceId,
        parentSpanId,
        spanId,
        timestamp: new Date().toISOString(),
        endpoint,
        method: req.method,
        originIp,
        userAgent,
        userId: ctx.userId,
        businessId: ctx.businessId,
        userRole: ctx.userRole,
        sessionId: ctx.sessionId,
        deviceId: dev.deviceId,
        deviceCategory: dev.deviceCategory,
        osName: dev.osName,
        browserName: dev.browserName,
        statusCode,
        durationMs,
        responseSizeBytes,
        errorClass,
        errorMessage,
        rateLimitResult: ctx.rateLimitResult ?? "not_checked",
        authResult: ctx.authResult ?? "anonymous",
        authzResult: ctx.authzResult ?? "not_checked",
        tenantIsolationResult: ctx.tenantIsolationResult ?? "not_applicable",
        dbReads: ctx.dbReads,
        dbWrites: ctx.dbWrites,
        dbDeletes: ctx.dbDeletes,
        dbErrors: ctx.dbErrors,
        dbDurationMs: ctx.dbDurationMs,
        externalCalls: ctx.externalCalls,
        bgTasks: ctx.bgTasks,
        slowQueries: ctx.slowQueries,
      });
    }
  };
}
