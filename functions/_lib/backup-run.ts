/**
 * Backup push core (extracted from functions/api/backup/run.ts so the manual
 * endpoint and the FE-1 scheduler share one implementation).
 *
 * Pushes the full JSON export to every enabled target (WebDAV or S3), records
 * a backup_runs row per target and stamps backup_targets.last_run_at/status.
 */
import type { Env } from './env';
import { decryptField, sha256Hex } from './crypto';
import { newId } from './ids';
import { collectExportBody } from '../api/export';
import { webdavPut } from './webdav';
import { s3Put } from './s3';

interface TargetRow {
  id: string;
  kind: string;
  endpoint: string;
  bucket: string | null;
  username: string | null;
  encrypted_secret: string | null;
  remote_path: string;
  enabled: number;
}

export interface BackupRunResult {
  targetId: string;
  status: 'ok' | 'failed';
  error?: string;
}

/** Extract the AWS region from a virtual-host S3 endpoint; default if absent. */
export function s3Region(endpoint: string): string {
  const m = endpoint.match(/s3\.([a-z0-9-]+)\.amazonaws\.com/);
  return m ? m[1] : 'us-east-1';
}

export async function runBackupsForUser(
  env: Env,
  userId: string,
  targetId?: string,
): Promise<BackupRunResult[]> {
  const targets = await env.DB.prepare(
    `SELECT * FROM backup_targets WHERE user_id = ? ${targetId ? 'AND id = ?' : 'AND enabled = 1'}`,
  )
    .bind(userId, ...(targetId ? [targetId] : []))
    .all<TargetRow>();

  const results: BackupRunResult[] = [];
  for (const t of targets.results) {
    const startedAt = new Date().toISOString();
    const runId = newId();
    try {
      const secret = await decryptField(t.encrypted_secret, env);
      if (secret == null) throw new Error('凭据解密失败（密钥可能已轮换，请重新保存目标）');

      const payload = await collectExportBody(env, userId);
      const fileName = `tagnest-${startedAt.slice(0, 10)}.json`;

      const push =
        t.kind === 'webdav'
          ? await webdavPut(
              { endpoint: t.endpoint, username: t.username ?? '', password: secret, remotePath: t.remote_path },
              fileName,
              payload,
              env,
            )
          : await s3Put(
              {
                endpoint: t.endpoint,
                bucket: t.bucket ?? '',
                region: s3Region(t.endpoint),
                accessKey: t.username ?? '',
                secretKey: secret,
                remotePath: t.remote_path,
              },
              fileName,
              payload,
              env,
            );

      if (!push.ok) throw new Error(`远端返回 HTTP ${push.status}`);

      const finishedAt = new Date().toISOString();
      const digest = await sha256Hex(payload);
      await env.DB.prepare(
        `INSERT INTO backup_runs (id, user_id, target_id, started_at, finished_at, status, bytes, sha256, error)
         VALUES (?, ?, ?, ?, ?, 'ok', ?, ?, NULL)`,
      )
        .bind(runId, userId, t.id, startedAt, finishedAt, push.bytes, digest)
        .run();
      await env.DB.prepare(
        `UPDATE backup_targets SET last_run_at=?, last_status=?, updated_at=? WHERE id=? AND user_id=?`,
      )
        .bind(finishedAt, 'ok', finishedAt, t.id, userId)
        .run();
      results.push({ targetId: t.id, status: 'ok' });
    } catch (e) {
      const finishedAt = new Date().toISOString();
      const msg = e instanceof Error ? e.message : String(e);
      await env.DB.prepare(
        `INSERT INTO backup_runs (id, user_id, target_id, started_at, finished_at, status, bytes, sha256, error)
         VALUES (?, ?, ?, ?, ?, 'failed', NULL, NULL, ?)`,
      )
        .bind(runId, userId, t.id, startedAt, finishedAt, msg)
        .run();
      await env.DB.prepare(
        `UPDATE backup_targets SET last_run_at=?, last_status=?, updated_at=? WHERE id=? AND user_id=?`,
      )
        .bind(finishedAt, 'failed', finishedAt, t.id, userId)
        .run();
      results.push({ targetId: t.id, status: 'failed', error: msg });
    }
  }
  return results;
}
