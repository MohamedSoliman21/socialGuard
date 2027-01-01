import { lte } from 'drizzle-orm';
import { and, eq, getDb, posts, recordAuditLog } from '@socialguard/db';

/**
 * Background worker that atomically publishes SCHEDULED posts whose scheduledFor <= NOW().
 */
export async function processDueScheduledPosts(): Promise<number> {
  const db = getDb();
  const now = new Date();

  const due = await db
    .select({
      id: posts.id,
      organizationId: posts.organizationId,
      title: posts.title,
      platform: posts.platform,
    })
    .from(posts)
    .where(and(eq(posts.status, 'SCHEDULED'), lte(posts.scheduledFor, now)))
    .limit(25);

  let publishedCount = 0;
  for (const post of due) {
    const updated = await db
      .update(posts)
      .set({
        status: 'PUBLISHED',
        publishedAt: now,
        updatedAt: now,
      })
      .where(and(eq(posts.id, post.id), eq(posts.status, 'SCHEDULED')))
      .returning({ id: posts.id });

    if (updated.length > 0) {
      publishedCount += 1;
      await recordAuditLog({
        organizationId: post.organizationId,
        actorId: null,
        actorEmail: 'system-scheduler@socialguard.internal',
        actorType: 'SYSTEM',
        action: 'post.auto_published',
        resourceType: 'Post',
        resourceId: post.id,
        outcome: 'SUCCESS',
        severity: 'INFO',
        metadata: { title: post.title, platform: post.platform },
      });
    }
  }

  return publishedCount;
}

export function startScheduledPostWorker(intervalMs = 60_000): () => void {
  const timer = setInterval(() => {
    processDueScheduledPosts().catch((err) => {
      console.error('[SocialGuard Scheduler] Error publishing scheduled posts:', err);
    });
  }, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
