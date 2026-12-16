import { describe, expect, it } from 'vitest';
import {
  EVENT_NAME,
  individualCopy,
  participantEntry,
  teamCopy,
  teamEntry,
  type CertificatePerson,
  type CertificateTeam,
} from './certificate-text.js';

const person = (patch: Partial<CertificatePerson> = {}): CertificatePerson => ({
  name: 'Ana Clara',
  email: 'ana@escola.br',
  cpf: '12345678901',
  status: 'CONFIRMED',
  checkedInAt: '2026-11-24T12:00:00.000Z',
  ...patch,
});

const team = (patch: Partial<CertificateTeam> = {}): CertificateTeam => ({
  name: 'Íris',
  advisorName: 'Helena Costa',
  advisorEmail: 'helena@escola.br',
  advisorCheckedInAt: '2026-11-24T12:00:00.000Z',
  withdrawnAt: null,
  members: [
    { fullName: 'Lia Souza', releasedAt: null, checkedInAt: '2026-11-24T12:00:00.000Z' },
    { fullName: 'Bia Lima', releasedAt: null, checkedInAt: '2026-11-24T12:00:00.000Z' },
  ],
  modalities: [{ name: 'Sumô', status: 'CONFIRMED' }],
  ...patch,
});

describe('texto do certificado', () => {
  it('deixa em negrito só o nome e o evento no certificado individual', () => {
    const copy = individualCopy('Ana Clara', '123.456.789-01');
    expect(copy.plain).toBe(
      `Certificamos que Ana Clara, CPF 123.456.789-01, participou do evento “${EVENT_NAME}” realizado em 24/11/2026 a 25/11/2026 contabilizando carga horária total de 16 horas.`,
    );
    expect(copy.runs.filter((run) => run.bold).map((run) => run.text)).toEqual(['Ana Clara', EVENT_NAME]);
    expect(copy.runs.map((run) => run.text).join('')).toBe(copy.plain);
  });

  it('usa singular, plural e a lista de modalidades', () => {
    const one = teamCopy(['Lia Souza'], 'Íris', ['Sumô']);
    expect(one.plain).toContain('Lia Souza participou');
    expect(one.plain).toContain(`“${EVENT_NAME}”`);
    expect(one.plain).toContain('com a Equipe Íris na Modalidade Sumô.');
    expect(one.runs.filter((run) => run.bold).map((run) => run.text)).toEqual(['Lia Souza', EVENT_NAME]);

    const many = teamCopy(['Lia Souza', 'Bia Lima', 'Cora Dias'], 'Íris', ['Caça Balão', 'Sumô', 'Corrida']);
    expect(many.plain).toContain('Lia Souza, Bia Lima e Cora Dias participaram');
    expect(many.plain).toContain('nas Modalidades Caça Balão, Sumô e Corrida.');
    expect(many.runs.filter((run) => run.bold).map((run) => run.text)).toEqual([
      'Lia Souza',
      'Bia Lima',
      'Cora Dias',
      EVENT_NAME,
    ]);
    expect(many.plain).not.toContain('**');
  });

  it('só inclui quem fez check-in e bloqueia CPF ou e-mail ausente', () => {
    expect(participantEntry(person({ checkedInAt: null }))).toBeNull();
    expect(participantEntry(person({ status: 'CANCELLED' }))).toBeNull();
    expect(participantEntry(person({ cpf: '' }))?.blocked).toBe('Sem CPF');
    expect(participantEntry(person({ email: ' ' }))?.blocked).toBe('Sem e-mail da inscrição');
    expect(participantEntry(person({ email: 'ana', cpf: '' }))?.blocked).toBe('Sem e-mail da inscrição e sem CPF');

    const ready = participantEntry(person());
    expect(ready?.blocked).toBeNull();
    expect(ready?.summary).toContain('CPF 123.456.789-01');
    expect(ready?.runs).not.toBeNull();
  });

  it('monta a equipe só com quem está presente e com modalidade confirmada', () => {
    expect(teamEntry(team({ withdrawnAt: '2026-11-20T12:00:00.000Z' }))).toBeNull();
    expect(teamEntry(team({
      advisorCheckedInAt: null,
      members: [{ fullName: 'Lia Souza', releasedAt: null, checkedInAt: null }],
    }))).toBeNull();
    expect(teamEntry(team({
      advisorCheckedInAt: null,
      members: [{ fullName: 'Lia Souza', releasedAt: '2026-11-24T12:00:00.000Z', checkedInAt: '2026-11-24T12:00:00.000Z' }],
    }))).toBeNull();

    const released = teamEntry(team({
      advisorCheckedInAt: null,
      members: [
        { fullName: 'Lia Souza', releasedAt: '2026-11-24T12:00:00.000Z', checkedInAt: '2026-11-24T12:00:00.000Z' },
        { fullName: 'Bia Lima', releasedAt: null, checkedInAt: '2026-11-24T12:00:00.000Z' },
      ],
    }));
    expect(released?.summary).toContain('Bia Lima participou');
    expect(released?.summary).not.toContain('Lia Souza');
    expect(released?.summary).not.toContain('Helena Costa');

    const present = teamEntry(team({
      modalities: [
        { name: 'Sumô', status: 'WAITLIST' },
        { name: 'Caça Balão', status: 'CONFIRMED' },
      ],
    }));
    expect(present?.summary).toContain('Lia Souza, Bia Lima e Helena Costa participaram');
    expect(present?.summary).toContain('na Modalidade Caça Balão.');
    expect(present?.summary).not.toContain('Sumô');

    expect(teamEntry(team({ modalities: [{ name: 'Sumô', status: 'WAITLIST' }] }))?.blocked).toBe(
      'Sem modalidade confirmada',
    );
    expect(teamEntry(team({ advisorEmail: '', modalities: [] }))?.blocked).toBe(
      'Sem e-mail do orientador e sem modalidade confirmada',
    );
  });
});
