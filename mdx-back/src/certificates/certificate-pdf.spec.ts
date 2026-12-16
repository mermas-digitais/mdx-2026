import { describe, expect, it } from 'vitest';
import { renderCertificate } from './certificate-pdf.js';
import { individualCopy, teamCopy } from './certificate-text.js';

describe('pdf do certificado', () => {
  it('devolve um PDF para o texto individual e para o da equipe', async () => {
    const individual = await renderCertificate(individualCopy('Ana Clara Pontes', '12345678901').runs);
    const team = await renderCertificate(teamCopy(
      ['Ana Souza', 'Bia Lima', 'Carla Dias', 'Dina Rocha', 'Eva Nunes', 'Helena Costa'],
      'Estrelas de Imperatriz',
      ['Caça Balão', 'Sumô', 'Corrida com obstáculos'],
    ).runs);
    expect(Buffer.from(individual.subarray(0, 4)).toString()).toBe('%PDF');
    expect(Buffer.from(team.subarray(0, 4)).toString()).toBe('%PDF');
    expect(individual.byteLength).toBeGreaterThan(1000);
    expect(team.byteLength).toBeGreaterThan(1000);
  });
});
