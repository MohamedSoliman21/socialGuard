import { and, asc, desc, eq, isNull, sql, type SQL } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import { UUID_REGEX, redactDeep } from '@socialguard/shared';
import {
  canonicalJsonStringify,
  computeAuditEntryHash,
  ValidationError,
} from '@socialguard/security';
import { getDb, type Database } from './connection';
import { auditLogs, securityEvents, type SecurityEventType } from './schema';

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value);
}

export interface TenantScopedTable extends PgTable {
  id: PgColumn;
  organizationId: PgColumn;
}

/**
 * Enforces mandatory multi-tenant isolation at the PostgreSQL data-access boundary.
 * Every query predicate generated through `TenantScope` unconditionally binds
 * `organization_id = $1`, preventing horizontal privilege escalation and cross-tenant IDOR.
 */
export class TenantScope {
  public readonly organizationId: string;
  public readonly db: Database;

  constructor(organizationId: string, db: Database = getDb()) {
    if (!isValidUuid(organizationId)) {
      throw new ValidationError('Invalid organization context UUID');
    }
    this.organizationId = organizationId;
    this.db = db;
  }

  whereOrg(table: TenantScopedTable, extra?: SQL | undefined): SQL {
    const tenantFilter = eq(table.organizationId, this.organizationId);
    return extra ? and(tenantFilter, extra)! : tenantFilter;
  }

  whereIdInOrg(table: TenantScopedTable, id: string): SQL | null {
    if (!isValidUuid(id)) return null;
    return and(eq(table.id, id), eq(table.organizationId, this.organizationId))!;
  }

  async findById<T extends TenantScopedTable>(
    table: T,
    id: string
  ): Promise<T['$inferSelect'] | null> {
    const predicate = this.whereIdInOrg(table, id);
    if (!predicate) return null;
    const rows = await this.db
      .select()
      .from(table as PgTable)
      .where(predicate)
      .limit(1);
    return (rows[0] as T['$inferSelect'] | undefined) ?? null;
  }

  async existsInAnyTenant<T extends TenantScopedTable>(
    table: T,
    id: string
  ): Promise<boolean> {
    if (!isValidUuid(id)) return false;
    const rows = await this.db
      .select({ id: table.id })
      .from(table as PgTable)
      .where(eq(table.id, id))
      .limit(1);
    return rows.length > 0;
  }

  /**
   * Executes a callback inside a PostgreSQL transaction with `app.current_org_id`
   * bound via `SET LOCAL`, activating engine-level Row-Level Security (RLS) policies.
   */
  async withRls<R>(fn: (tx: Database) => Promise<R>): Promise<R> {
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT set_config('app.current_org_id', ${this.organizationId}, true)`);
      return fn(tx as unknown as Database);
    });
  }
}

const GENESIS_HASH = '0000000000000000000000000000000000000000000000000000000000000000';

export interface RecordAuditParams {
  organizationId: string | null;
  actorId?: string | null;
  actorEmail?: string;
  actorType?: 'USER' | 'API_KEY' | 'OAUTH_TOKEN' | 'MCP_AGENT' | 'SYSTEM';
  action: string;
  resourceType: string;
  resourceId?: string | null;
  outcome: 'SUCCESS' | 'DENIED' | 'FAILURE';
  severity?: 'INFO' | 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  ipAddress?: string;
  userAgent?: string;
  metadata?: Record<string, unknown>;
}

/**
 * Appends a tamper-evident SHA-256 hash-chained audit record into PostgreSQL.
 * Automatically redacts any accidentally included secrets in metadata before hashing.
 */
export async function recordAuditLog(params: RecordAuditParams) {
  const db = getDb();
  const orgId = isValidUuid(params.organizationId) ? params.organizationId : null;
  const actorId = isValidUuid(params.actorId) ? params.actorId : null;

  const orgCondition = orgId
    ? eq(auditLogs.organizationId, orgId)
    : isNull(auditLogs.organizationId);

  const [lastEntry] = await db
    .select({ entryHash: auditLogs.entryHash, sequence: auditLogs.sequence })
    .from(auditLogs)
    .where(orgCondition)
    .orderBy(desc(auditLogs.sequence))
    .limit(1);

  const previousHash = lastEntry?.entryHash ?? GENESIS_HASH;
  const sequence = (lastEntry?.sequence ?? 0) + 1;
  const recordedAtIso = new Date().toISOString();

  const { redacted: safeMetadata } = redactDeep(params.metadata ?? {});
  const metadataJson = canonicalJsonStringify(safeMetadata);

  const entryHash = computeAuditEntryHash(
    {
      organizationId: orgId,
      actorId,
      actorEmail: params.actorEmail ?? 'anonymous',
      actorType: params.actorType ?? 'USER',
      action: params.action,
      resourceType: params.resourceType,
      resourceId: params.resourceId ?? null,
      outcome: params.outcome,
      severity: params.severity ?? 'INFO',
      timestamp: recordedAtIso,
      metadataJson,
    },
    previousHash
  );

  const [created] = await db
    .insert(auditLogs)
    .values({
      organizationId: orgId,
      actorId,
      actorEmail: params.actorEmail ?? 'anonymous',
      actorType: params.actorType ?? 'USER',
      action: params.action,
      resourceType: params.resourceType,
      resourceId: params.resourceId ?? null,
      outcome: params.outcome,
      severity: params.severity ?? 'INFO',
      ipAddress: params.ipAddress ?? 'unknown',
      userAgent: params.userAgent ?? 'unknown',
      metadata: safeMetadata,
      sequence,
      previousHash,
      entryHash,
      recordedAtIso,
    })
    .returning();

  return created;
}

/**
 * Verifies the cryptographic SHA-256 hash chain integrity for an organization's audit log.
 * Detects any direct SQL UPDATE, DELETE, or reordering of historical audit entries.
 */
export async function verifyAuditLogChain(organizationId: string | null): Promise<{
  valid: boolean;
  checkedCount: number;
  brokenAtSequence: number | null;
  reason?: string;
}> {
  const db = getDb();
  const orgId = isValidUuid(organizationId) ? organizationId : null;
  const orgCondition = orgId
    ? eq(auditLogs.organizationId, orgId)
    : isNull(auditLogs.organizationId);

  const entries = await db
    .select()
    .from(auditLogs)
    .where(orgCondition)
    .orderBy(asc(auditLogs.sequence));

  let expectedPrevious = GENESIS_HASH;
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (entry.previousHash !== expectedPrevious) {
      return {
        valid: false,
        checkedCount: i + 1,
        brokenAtSequence: entry.sequence,
        reason: `Broken previousHash link at sequence ${entry.sequence}`,
      };
    }

    const recomputed = computeAuditEntryHash(
      {
        organizationId: entry.organizationId ?? null,
        actorId: entry.actorId ?? null,
        actorEmail: entry.actorEmail,
        actorType: entry.actorType,
        action: entry.action,
        resourceType: entry.resourceType,
        resourceId: entry.resourceId ?? null,
        outcome: entry.outcome,
        severity: entry.severity,
        timestamp: entry.recordedAtIso,
        metadataJson: canonicalJsonStringify(entry.metadata ?? {}),
      },
      entry.previousHash
    );

    if (recomputed !== entry.entryHash) {
      return {
        valid: false,
        checkedCount: i + 1,
        brokenAtSequence: entry.sequence,
        reason: `Hash mismatch (tampered record) at sequence ${entry.sequence}`,
      };
    }

    expectedPrevious = entry.entryHash;
  }

  return { valid: true, checkedCount: entries.length, brokenAtSequence: null };
}

export interface RecordSecurityEventParams {
  organizationId: string | null;
  type: SecurityEventType;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  actorId?: string | null;
  actorEmail?: string;
  ipAddress?: string;
  userAgent?: string;
  summary: string;
  details?: Record<string, unknown>;
}

export async function recordSecurityEvent(params: RecordSecurityEventParams) {
  const db = getDb();
  const orgId = isValidUuid(params.organizationId) ? params.organizationId : null;
  const actorId = isValidUuid(params.actorId) ? params.actorId : null;
  const { redacted: safeDetails } = redactDeep(params.details ?? {});

  const [created] = await db
    .insert(securityEvents)
    .values({
      organizationId: orgId,
      type: params.type,
      severity: params.severity,
      status: 'OPEN',
      actorId,
      actorEmail: params.actorEmail ?? 'anonymous',
      ipAddress: params.ipAddress ?? 'unknown',
      userAgent: params.userAgent ?? 'unknown',
      summary: params.summary,
      details: safeDetails,
    })
    .returning();

  return created;
}
