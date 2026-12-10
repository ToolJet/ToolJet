import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { randomBytes } from 'crypto';
import * as bcrypt from 'bcrypt';
import { DataSource } from 'typeorm';
import { ActionDetail, sha256 } from './request-binding';
import { CONFIRMATION_TTL_MINUTES, GRANT_MAX_MINUTES, GRANT_TTL_MINUTES, MAX_FAILED_ATTEMPTS } from './constants';

export type ActionSummary = { action: string; method: string; path: string; details: ActionDetail[] };

export type Confirmation = {
  id: string;
  userId: string;
  email: string;
  summary: ActionSummary;
  expiresAt: Date;
};

export type ConfirmationStatus = 'pending' | 'approved' | 'used' | 'expired';

export type ApproveResult =
  | 'approved'
  | 'wrong-password'
  | 'not-pending' // expired, already approved, too many wrong passwords, or opened in another window since
  | 'wrong-key';

/**
 * Stores confirmations in `action_confirmations`. Raw SQL so each step is one atomic statement: a confirmation is
 * approved once, used once, and only by the session that asked for it.
 */
@Injectable()
export class ActionConfirmationsService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async create(input: {
    userId: string;
    sessionId: string;
    organizationId?: string;
    requestHash: string;
    summary: ActionSummary;
  }): Promise<string> {
    await this.dataSource.query(
      `DELETE FROM action_confirmations
        WHERE expires_at < now() - interval '1 hour'
          AND (grant_expires_at IS NULL OR grant_expires_at < now() - interval '1 hour')`
    );
    const [{ id }] = await this.dataSource.query(
      `INSERT INTO action_confirmations (user_id, session_id, organization_id, request_hash, summary, expires_at)
       VALUES ($1, $2, $3, $4, $5, now() + make_interval(mins => $6))
       RETURNING id`,
      [
        input.userId,
        input.sessionId,
        input.organizationId ?? null,
        input.requestHash,
        JSON.stringify(input.summary),
        CONFIRMATION_TTL_MINUTES,
      ]
    );
    return id;
  }

  /** Marks an approved confirmation used, if it matches this session and this exact request. */
  async consume(input: { id: string; userId: string; sessionId: string; requestHash: string }): Promise<boolean> {
    const rows = await this.dataSource.query(
      `UPDATE action_confirmations SET used_at = now()
        WHERE id = $1 AND user_id = $2 AND session_id = $3 AND request_hash = $4
          AND approved_at IS NOT NULL AND used_at IS NULL AND expires_at > now()
        RETURNING id`,
      [input.id, input.userId, input.sessionId, input.requestHash]
    );
    return rowCount(rows) === 1;
  }

  /**
   * Opens the confirmed window for a confirmation just used: returns a secret that skips the password for
   * GRANT_TTL_MINUTES, for the same user, session and workspace. Only the hash is stored. `used_at`, set when the
   * confirmed request went through, marks when the password was given.
   */
  async openGrant(id: string): Promise<string | undefined> {
    const secret = randomBytes(32).toString('base64url');
    const rows = await this.dataSource.query(
      `UPDATE action_confirmations SET grant_hash = $2, grant_expires_at = now() + make_interval(mins => $3)
        WHERE id = $1 AND used_at IS NOT NULL AND grant_hash IS NULL
        RETURNING id`,
      [id, sha256(secret), GRANT_TTL_MINUTES]
    );
    return rowCount(rows) === 1 ? secret : undefined;
  }

  /**
   * Uses the window: true if this secret is a live grant of this user, session and workspace. Each use keeps it open
   * GRANT_TTL_MINUTES longer, up to GRANT_MAX_MINUTES after the password was given.
   */
  async useGrant(input: { secret: string; userId: string; sessionId: string; organizationId?: string }) {
    const rows = await this.dataSource.query(
      `UPDATE action_confirmations
          SET grant_expires_at = LEAST(now() + make_interval(mins => $5), used_at + make_interval(mins => $6))
        WHERE grant_hash = $1 AND user_id = $2 AND session_id = $3
          AND organization_id IS NOT DISTINCT FROM $4 AND grant_expires_at > now()
          AND used_at + make_interval(mins => $6) > now()
        RETURNING id`,
      [
        sha256(input.secret),
        input.userId,
        input.sessionId,
        input.organizationId ?? null,
        GRANT_TTL_MINUTES,
        GRANT_MAX_MINUTES,
      ]
    );
    return rowCount(rows) === 1;
  }

  /**
   * Gives the confirm window a new one-time key and returns what to show. Only the window that opened last can
   * approve: opening the page again replaces the key.
   */
  async openWindow(id: string): Promise<{ confirmation: Confirmation; pageKey: string } | undefined> {
    const pageKey = randomBytes(32).toString('base64url');
    const rows = await this.dataSource.query(
      `UPDATE action_confirmations c SET page_key_hash = $2
         FROM users u
        WHERE c.id = $1 AND u.id = c.user_id
          AND c.approved_at IS NULL AND c.expires_at > now() AND c.failed_attempts < $3
        RETURNING c.id, c.user_id, u.email, c.summary, c.expires_at`,
      [id, sha256(pageKey), MAX_FAILED_ATTEMPTS]
    );
    const row = firstRow(rows);
    if (!row) return undefined;
    return {
      pageKey,
      confirmation: {
        id: row.id,
        userId: row.user_id,
        email: row.email,
        summary: row.summary,
        expiresAt: row.expires_at,
      },
    };
  }

  async approve(id: string, pageKey: string, password: string): Promise<ApproveResult> {
    return this.dataSource.transaction(async (manager) => {
      const [row] = await manager.query(
        `SELECT c.page_key_hash, u.password_digest AS password
           FROM action_confirmations c JOIN users u ON u.id = c.user_id
          WHERE c.id = $1 AND c.approved_at IS NULL AND c.expires_at > now() AND c.failed_attempts < $2
          FOR UPDATE OF c`,
        [id, MAX_FAILED_ATTEMPTS]
      );
      if (!row) return 'not-pending';
      if (!row.page_key_hash || typeof pageKey !== 'string' || sha256(pageKey) !== row.page_key_hash) {
        return 'wrong-key';
      }
      if (typeof password !== 'string' || !row.password || !(await bcrypt.compare(password, row.password))) {
        await manager.query(`UPDATE action_confirmations SET failed_attempts = failed_attempts + 1 WHERE id = $1`, [
          id,
        ]);
        return 'wrong-password';
      }
      await manager.query(`UPDATE action_confirmations SET approved_at = now() WHERE id = $1`, [id]);
      return 'approved';
    });
  }

  async status(id: string, userId: string, sessionId: string): Promise<ConfirmationStatus | undefined> {
    const [row] = await this.dataSource.query(
      `SELECT approved_at, used_at, expires_at > now() AS live, failed_attempts
         FROM action_confirmations WHERE id = $1 AND user_id = $2 AND session_id = $3`,
      [id, userId, sessionId]
    );
    if (!row) return undefined;
    if (row.used_at) return 'used';
    if (!row.live || row.failed_attempts >= MAX_FAILED_ATTEMPTS) return 'expired';
    return row.approved_at ? 'approved' : 'pending';
  }
}

/** `UPDATE ... RETURNING` through TypeORM's postgres driver gives `[rows, count]`. */
function rowCount(result: unknown): number {
  if (Array.isArray(result) && result.length === 2 && typeof result[1] === 'number') return result[1];
  return Array.isArray(result) ? result.length : 0;
}

function firstRow(result: unknown): Record<string, any> | undefined {
  if (Array.isArray(result) && result.length === 2 && Array.isArray(result[0])) return result[0][0];
  return Array.isArray(result) ? result[0] : undefined;
}
