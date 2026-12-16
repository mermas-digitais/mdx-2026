import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { MailerService } from '../auth/mailer.service.js';
import { EventsRepository } from '../events/events.repository.js';
import { RoboticsRepository } from '../events/robotics.repository.js';
import { CertificatesRepository } from './certificates.repository.js';
import { renderCertificate } from './certificate-pdf.js';
import {
  CERTIFICATE_FILENAME,
  participantEntry,
  teamEntry,
  type CertificateEntry,
  type TextRun,
} from './certificate-text.js';

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const sendSchema = z.object({
  items: z.array(z.object({
    kind: z.enum(['participant', 'team']),
    id: z.string().regex(UUID),
  })).min(1).max(10),
  resend: z.boolean().optional(),
});

export type CertificateListItem = {
  id: string;
  label: string;
  email: string;
  summary: string;
  blocked: string | null;
  sentAt: string | null;
  lastError: string | null;
};

type Kind = 'participant' | 'team';

type Draft = CertificateListItem & {
  kind: Kind;
  runs: TextRun[] | null;
};

type SendResult = {
  kind: Kind;
  id: string;
  status: 'sent' | 'error' | 'skipped';
  message: string;
};

@Injectable()
export class CertificatesService {
  constructor(
    private readonly events: EventsRepository,
    private readonly robotics: RoboticsRepository,
    private readonly certificates: CertificatesRepository,
    private readonly mailer: MailerService,
  ) {}

  async list(idOrSlug: string) {
    const loaded = await this.load(idOrSlug);
    return {
      event: loaded.event,
      participants: loaded.participants.map(publicItem),
      teams: loaded.teams.map(publicItem),
    };
  }

  async participantPdf(idOrSlug: string, registrationId: string): Promise<Uint8Array> {
    const loaded = await this.load(idOrSlug);
    return this.pdfOf(loaded.participants.find((item) => item.id === registrationId));
  }

  async teamPdf(idOrSlug: string, teamId: string): Promise<Uint8Array> {
    const loaded = await this.load(idOrSlug);
    return this.pdfOf(loaded.teams.find((item) => item.id === teamId));
  }

  async send(idOrSlug: string, body: unknown) {
    const parsed = sendSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Informe até 10 certificados.');
    const loaded = await this.load(idOrSlug);
    const resend = parsed.data.resend === true;
    const byKey = new Map<string, Draft>();
    for (const item of [...loaded.participants, ...loaded.teams]) byKey.set(`${item.kind}:${item.id}`, item);

    const results: SendResult[] = [];
    const jobs: { index: number; draft: Draft; pdf: Uint8Array }[] = [];
    const seen = new Set<string>();

    for (const item of parsed.data.items) {
      const key = `${item.kind}:${item.id}`;
      const draft = byKey.get(key);
      if (seen.has(key)) {
        results.push({ ...item, status: 'error', message: 'Certificado repetido no lote.' });
        continue;
      }
      seen.add(key);
      if (!draft) {
        results.push({ ...item, status: 'error', message: 'Certificado não encontrado.' });
        continue;
      }
      if (draft.blocked || !draft.runs) {
        results.push({ ...item, status: 'error', message: draft.blocked ?? 'Não foi possível gerar o certificado.' });
        continue;
      }
      if (draft.sentAt && !resend) {
        results.push({ ...item, status: 'skipped', message: 'Já enviado.' });
        continue;
      }
      try {
        const pdf = await renderCertificate(draft.runs);
        jobs.push({ index: results.length, draft, pdf });
        results.push({ ...item, status: 'error', message: '' });
      } catch {
        results.push({ ...item, status: 'error', message: 'Não foi possível gerar o certificado.' });
      }
    }

    const mailed = await this.mailer.sendCertificates(jobs.map((job) => ({
      to: job.draft.email,
      pdf: Buffer.from(job.pdf),
      filename: CERTIFICATE_FILENAME,
    })));

    for (let index = 0; index < jobs.length; index += 1) {
      const job = jobs[index];
      const mail = mailed[index] ?? { ok: false, message: 'Não foi possível enviar o e-mail.' };
      const sent = mail.ok;
      const message = sent ? '' : mail.message;
      await this.certificates.record({
        registrationId: job.draft.kind === 'participant' ? job.draft.id : null,
        teamId: job.draft.kind === 'team' ? job.draft.id : null,
        email: job.draft.email,
        sent,
        error: sent ? null : message,
      });
      job.draft.sentAt = sent ? new Date().toISOString() : job.draft.sentAt;
      job.draft.lastError = sent ? null : message;
      results[job.index] = {
        kind: job.draft.kind,
        id: job.draft.id,
        status: sent ? 'sent' : 'error',
        message,
      };
    }

    return {
      results,
      remaining: [...loaded.participants, ...loaded.teams].filter((item) => !item.blocked && !item.sentAt).length,
    };
  }

  private async pdfOf(draft: Draft | undefined): Promise<Uint8Array> {
    if (!draft?.runs) {
      throw draft?.blocked
        ? new BadRequestException(draft.blocked)
        : new NotFoundException('Certificado não encontrado.');
    }
    return renderCertificate(draft.runs);
  }

  private async load(idOrSlug: string) {
    const event = await this.events.findByIdOrSlug(idOrSlug);
    if (!event) throw new NotFoundException('Evento não encontrado.');
    const [participants, teams, deliveries] = await Promise.all([
      this.certificates.participants(event.id),
      this.robotics.teamsForEvent(event.id),
      this.certificates.deliveries(event.id),
    ]);
    const byRegistration = new Map(deliveries.flatMap((row) => row.registrationId ? [[row.registrationId, row] as const] : []));
    const byTeam = new Map(deliveries.flatMap((row) => row.teamId ? [[row.teamId, row] as const] : []));

    return {
      event: { id: event.id, slug: event.slug, title: event.title },
      participants: participants.flatMap((person) => {
        const entry = participantEntry(person);
        return entry ? [draftOf('participant', person.id, entry, byRegistration.get(person.id))] : [];
      }),
      teams: teams.flatMap((team) => {
        const entry = teamEntry(team);
        return entry ? [draftOf('team', team.id, entry, byTeam.get(team.id))] : [];
      }),
    };
  }
}

function draftOf(
  kind: Kind,
  id: string,
  entry: CertificateEntry,
  delivery: { sentAt: string | null; lastError: string | null } | undefined,
): Draft {
  return {
    kind,
    id,
    label: entry.label,
    email: entry.email,
    summary: entry.summary,
    blocked: entry.blocked,
    runs: entry.runs,
    sentAt: delivery?.sentAt ?? null,
    lastError: delivery?.lastError ?? null,
  };
}

function publicItem(item: Draft): CertificateListItem {
  return {
    id: item.id,
    label: item.label,
    email: item.email,
    summary: item.summary,
    blocked: item.blocked,
    sentAt: item.sentAt,
    lastError: item.lastError,
  };
}
