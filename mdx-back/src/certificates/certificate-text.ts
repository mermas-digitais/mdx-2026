export const EVENT_NAME = 'MDX STEAM 2026';
export const CERTIFICATE_FILENAME = 'certificado-mdx-steam-2026.pdf';

const OPEN_QUOTE = '\u201C';
const CLOSE_QUOTE = '\u201D';

export type TextRun = { text: string; bold: boolean };

export type CertificateCopy = {
  runs: TextRun[];
  plain: string;
};

export type CertificatePerson = {
  name: string;
  email: string;
  cpf: string;
  status: string;
  checkedInAt: string | null;
};

export type CertificateTeam = {
  name: string;
  advisorName: string;
  advisorEmail: string;
  advisorCheckedInAt: string | null;
  withdrawnAt: string | null;
  members: { fullName: string; releasedAt: string | null; checkedInAt: string | null }[];
  modalities: { name: string; status: string }[];
};

export type CertificateEntry = {
  label: string;
  email: string;
  summary: string;
  blocked: string | null;
  runs: TextRun[] | null;
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function formatCpf(value: string): string {
  const digits = value.replace(/\D/g, '');
  if (digits.length !== 11) return digits;
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
}

export function individualCopy(name: string, cpf: string): CertificateCopy {
  const runs: TextRun[] = [
    { text: 'Certificamos que ', bold: false },
    { text: name.trim(), bold: true },
    { text: `, CPF ${formatCpf(cpf)}, participou do evento ${OPEN_QUOTE}`, bold: false },
    { text: EVENT_NAME, bold: true },
    {
      text: `${CLOSE_QUOTE} realizado em 24/11/2026 a 25/11/2026 contabilizando carga horária total de 16 horas.`,
      bold: false,
    },
  ];
  return { runs, plain: runs.map((run) => run.text).join('') };
}

export function teamCopy(names: string[], teamName: string, modalities: string[]): CertificateCopy {
  const verb = names.length === 1 ? 'participou' : 'participaram';
  const runs: TextRun[] = [
    { text: 'Certificamos que ', bold: false },
    ...nameRuns(names.map((name) => name.trim()).filter(Boolean)),
    { text: ` ${verb} do evento ${OPEN_QUOTE}`, bold: false },
    { text: EVENT_NAME, bold: true },
    {
      text: `${CLOSE_QUOTE} no 3º Desafio de Robótica com a Equipe ${teamName.trim()}${modalityPhrase(modalities)}.`,
      bold: false,
    },
  ];
  return { runs, plain: runs.map((run) => run.text).join('') };
}

export function participantEntry(person: CertificatePerson): CertificateEntry | null {
  if (person.status !== 'CONFIRMED' || !person.checkedInAt) return null;
  const name = person.name.trim();
  const email = person.email.trim();
  const cpf = person.cpf.replace(/\D/g, '');
  const reasons: string[] = [];
  if (!name) reasons.push('Sem nome');
  if (!email || !EMAIL.test(email)) reasons.push('Sem e-mail da inscrição');
  if (cpf.length !== 11) reasons.push('Sem CPF');
  const copy = name && cpf.length === 11 ? individualCopy(name, cpf) : null;
  return {
    label: name || 'Sem nome',
    email,
    summary: copy?.plain ?? '',
    blocked: joinReasons(reasons),
    runs: copy?.runs ?? null,
  };
}

export function teamEntry(team: CertificateTeam): CertificateEntry | null {
  if (team.withdrawnAt) return null;
  const names = team.members
    .filter((member) => !member.releasedAt && member.checkedInAt && member.fullName.trim())
    .map((member) => member.fullName.trim());
  if (team.advisorCheckedInAt && team.advisorName.trim()) names.push(team.advisorName.trim());
  if (names.length === 0) return null;

  const modalities = team.modalities
    .filter((item) => item.status === 'CONFIRMED' && item.name.trim())
    .map((item) => item.name.trim());
  const email = team.advisorEmail.trim();
  const reasons: string[] = [];
  if (!email || !EMAIL.test(email)) reasons.push('Sem e-mail do orientador');
  if (modalities.length === 0) reasons.push('Sem modalidade confirmada');
  const copy = modalities.length > 0 ? teamCopy(names, team.name, modalities) : null;
  return {
    label: team.name.trim() || 'Equipe',
    email,
    summary: copy?.plain ?? '',
    blocked: joinReasons(reasons),
    runs: copy?.runs ?? null,
  };
}

function nameRuns(names: string[]): TextRun[] {
  const runs: TextRun[] = [];
  names.forEach((name, index) => {
    if (index > 0) {
      runs.push({ text: index === names.length - 1 ? ' e ' : ', ', bold: false });
    }
    runs.push({ text: name, bold: true });
  });
  return runs;
}

function modalityPhrase(names: string[]): string {
  const clean = names.map((name) => name.trim()).filter(Boolean);
  if (clean.length === 0) return '';
  if (clean.length === 1) return ` na Modalidade ${clean[0]}`;
  return ` nas Modalidades ${joinPlain(clean)}`;
}

function joinPlain(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`;
}

function joinReasons(reasons: string[]): string | null {
  if (reasons.length === 0) return null;
  return reasons
    .map((reason, index) => (index === 0 ? reason : reason.charAt(0).toLowerCase() + reason.slice(1)))
    .join(' e ');
}
