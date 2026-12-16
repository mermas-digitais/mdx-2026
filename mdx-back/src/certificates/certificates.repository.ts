import { randomBytes, randomUUID } from 'node:crypto';
import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import pg from 'pg';

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type StoredParticipant = {
  id: string;
  name: string;
  email: string;
  cpf: string;
  status: string;
  checkedInAt: string | null;
};

export type StoredDelivery = {
  registrationId: string | null;
  teamId: string | null;
  sentAt: string | null;
  lastError: string | null;
};

type ParticipantRow = {
  id: string;
  name: string | null;
  email: string | null;
  cpf: string | null;
  status: string;
  checked_in_at: Date | null;
};

type DeliveryRow = {
  registration_id: string | null;
  team_id: string | null;
  sent_at: Date | null;
  last_error: string | null;
};

@Injectable()
export class CertificatesRepository implements OnModuleDestroy {
  private readonly pool: pg.Pool;

  constructor(config: ConfigService) {
    const connectionString = config.getOrThrow<string>('DATABASE_URL');
    this.pool = new pg.Pool({
      connectionString,
      max: 5,
      options: '-c timezone=UTC',
      ssl: connectionString.includes('sslmode=require')
        ? { rejectUnauthorized: false }
        : undefined,
    });
    this.pool.on('error', () => undefined);
    pg.types.setTypeParser(1114, (value: string) => new Date(`${value.replace(' ', 'T')}Z`));
  }

  async onModuleDestroy() {
    await this.pool.end();
  }

  async participants(eventId: string): Promise<StoredParticipant[]> {
    if (!UUID.test(eventId)) return [];
    const result = await this.pool.query<ParticipantRow>(
      `SELECT r.id,
              COALESCE(r.answers->>'name', '') AS name,
              COALESCE(r.answers->>'email', '') AS email,
              COALESCE(u.cpf, '') AS cpf,
              r.status,
              r.checked_in_at
       FROM registrations r
       JOIN users u ON u.id = r.user_id
       WHERE r.event_id = $1
         AND r.status = 'CONFIRMED'
         AND r.checked_in_at IS NOT NULL
       ORDER BY lower(COALESCE(r.answers->>'name', '')), r.created_at`,
      [eventId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      name: row.name ?? '',
      email: row.email ?? '',
      cpf: row.cpf ?? '',
      status: row.status,
      checkedInAt: row.checked_in_at ? new Date(row.checked_in_at).toISOString() : null,
    }));
  }

  async deliveries(eventId: string): Promise<StoredDelivery[]> {
    if (!UUID.test(eventId)) return [];
    const result = await this.pool.query<DeliveryRow>(
      `SELECT c.registration_id, c.team_id, c.sent_at, c.last_error
       FROM certificates c
       LEFT JOIN registrations r ON r.id = c.registration_id
       LEFT JOIN robotics_teams t ON t.id = c.team_id
       WHERE r.event_id = $1 OR t.event_id = $1`,
      [eventId],
    );
    return result.rows.map((row) => ({
      registrationId: row.registration_id,
      teamId: row.team_id,
      sentAt: row.sent_at ? new Date(row.sent_at).toISOString() : null,
      lastError: row.last_error,
    }));
  }

  async record(input: {
    registrationId: string | null;
    teamId: string | null;
    email: string;
    sent: boolean;
    error: string | null;
  }): Promise<void> {
    const email = input.email.slice(0, 320);
    const error = input.error?.slice(0, 400) ?? null;
    const sql = input.registrationId ? PARTICIPANT_UPSERT : TEAM_UPSERT;
    const ownerId = input.registrationId ?? input.teamId;
    if (!ownerId || !UUID.test(ownerId)) return;

    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        await this.pool.query(sql, [
          randomUUID(),
          ownerId,
          randomBytes(8).toString('hex'),
          email,
          input.sent,
          error,
        ]);
        return;
      } catch (caught) {
        if (constraintOf(caught) === 'certificates_code_key' && attempt < 2) continue;
        throw caught;
      }
    }
  }
}

const PARTICIPANT_UPSERT = `
  INSERT INTO certificates (id, registration_id, code, recipient_email, sent_at, last_error)
  VALUES ($1, $2, $3, $4, CASE WHEN $5::boolean THEN NOW() ELSE NULL END, $6)
  ON CONFLICT (registration_id) DO UPDATE
  SET recipient_email = EXCLUDED.recipient_email,
      sent_at = CASE WHEN $5::boolean THEN NOW() ELSE certificates.sent_at END,
      last_error = EXCLUDED.last_error
`;

const TEAM_UPSERT = `
  INSERT INTO certificates (id, team_id, code, recipient_email, sent_at, last_error)
  VALUES ($1, $2, $3, $4, CASE WHEN $5::boolean THEN NOW() ELSE NULL END, $6)
  ON CONFLICT (team_id) DO UPDATE
  SET recipient_email = EXCLUDED.recipient_email,
      sent_at = CASE WHEN $5::boolean THEN NOW() ELSE certificates.sent_at END,
      last_error = EXCLUDED.last_error
`;

function constraintOf(error: unknown): string | null {
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === '23505' &&
    'constraint' in error &&
    typeof error.constraint === 'string'
  ) {
    return error.constraint;
  }
  return null;
}
