import { AsyncLocalStorage } from "node:async_hooks";

export interface SlowQuerySample {
  sqlPreview: string;
  operation: "READ" | "INSERT" | "UPDATE" | "DELETE" | "TX" | "OTHER";
  durationMs: number;
  failed: boolean;
  errorMessage?: string;
  timestamp: string;
}

export interface ExternalCallSample {
  target: string;
  method: string;
  status?: number;
  durationMs: number;
  failed: boolean;
}

export interface RequestTelemetryContext {
  requestId: string;
  traceId: string;
  parentSpanId?: string;
  spanId: string;
  endpoint: string;
  method: string;
  startedAtMs: number;
  userId?: string;
  businessId?: string;
  userRole?: string;
  sessionId?: string;
  deviceId?: string;
  deviceCategory?: string;
  osName?: string;
  browserName?: string;
  authResult?: "authenticated" | "unauthenticated" | "failed" | "anonymous";
  authzResult?: "allowed" | "denied" | "not_checked";
  rateLimitResult?: "allowed" | "limited" | "not_checked";
  tenantIsolationResult?: "verified" | "violation" | "not_applicable";
  dbReads: number;
  dbWrites: number;
  dbDeletes: number;
  dbErrors: number;
  dbDurationMs: number;
  slowQueries: SlowQuerySample[];
  externalCalls: ExternalCallSample[];
  bgTasks: string[];
  errors: string[];
}

const telemetryStorage = new AsyncLocalStorage<RequestTelemetryContext>();

export function runWithTelemetryContext<T>(
  ctx: RequestTelemetryContext,
  fn: () => T
): T {
  return telemetryStorage.run(ctx, fn);
}

export function getTelemetryContext(): RequestTelemetryContext | undefined {
  return telemetryStorage.getStore();
}

export function setTelemetryActor(actor: {
  userId?: string;
  businessId?: string;
  userRole?: string;
  sessionId?: string;
  authResult?: RequestTelemetryContext["authResult"];
  authzResult?: RequestTelemetryContext["authzResult"];
  tenantIsolationResult?: RequestTelemetryContext["tenantIsolationResult"];
}): void {
  const ctx = telemetryStorage.getStore();
  if (!ctx) return;
  if (actor.userId !== undefined) ctx.userId = actor.userId;
  if (actor.businessId !== undefined) ctx.businessId = actor.businessId;
  if (actor.userRole !== undefined) ctx.userRole = actor.userRole;
  if (actor.sessionId !== undefined) ctx.sessionId = actor.sessionId;
  if (actor.authResult !== undefined) ctx.authResult = actor.authResult;
  if (actor.authzResult !== undefined) ctx.authzResult = actor.authzResult;
  if (actor.tenantIsolationResult !== undefined) {
    ctx.tenantIsolationResult = actor.tenantIsolationResult;
  }
}

export function recordDbOpInContext(op: {
  operation: SlowQuerySample["operation"];
  durationMs: number;
  sqlPreview: string;
  failed: boolean;
  errorMessage?: string;
}): void {
  const ctx = telemetryStorage.getStore();
  if (!ctx) return;

  if (op.operation === "READ") ctx.dbReads += 1;
  else if (op.operation === "INSERT" || op.operation === "UPDATE") ctx.dbWrites += 1;
  else if (op.operation === "DELETE") ctx.dbDeletes += 1;

  if (op.failed) ctx.dbErrors += 1;
  ctx.dbDurationMs += op.durationMs;

  if (op.durationMs >= 50 || op.failed) {
    if (ctx.slowQueries.length < 20) {
      ctx.slowQueries.push({
        sqlPreview: op.sqlPreview.slice(0, 240),
        operation: op.operation,
        durationMs: Number(op.durationMs.toFixed(2)),
        failed: op.failed,
        errorMessage: op.errorMessage,
        timestamp: new Date().toISOString(),
      });
    }
  }
}
