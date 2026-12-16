import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb, type PDFFont } from 'pdf-lib';
import type { TextRun } from './certificate-text.js';

const INK = rgb(0x33 / 255, 0, 0x43 / 255);
const SIZES = [18, 16, 15, 14, 13, 12, 11];
const LINE_GAP = 1.45;

// Área branca livre na arte de 842×595: abaixo de CERTIFICADO, acima da data
// e das assinaturas, e ainda fora da ilustração da esquerda. O bloco fica
// centralizado nessa faixa.
const ART_WIDTH = 842;
const ART_HEIGHT = 595;
const SAFE = { x: 110, bottom: 322, width: 622, height: 128 };

type Assets = { png: Uint8Array; regular: Uint8Array; bold: Uint8Array };

let assets: Promise<Assets> | null = null;

export async function renderCertificate(runs: TextRun[]): Promise<Uint8Array> {
  const files = await loadAssets();
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const [png, regular, bold] = await Promise.all([
    pdf.embedPng(files.png),
    pdf.embedFont(files.regular, { subset: true }),
    pdf.embedFont(files.bold, { subset: true }),
  ]);
  const page = pdf.addPage([png.width, png.height]);
  page.drawImage(png, { x: 0, y: 0, width: png.width, height: png.height });

  const scaleX = png.width / ART_WIDTH;
  const scaleY = png.height / ART_HEIGHT;
  const safe = {
    x: SAFE.x * scaleX,
    bottom: SAFE.bottom * scaleY,
    width: SAFE.width * scaleX,
    height: SAFE.height * scaleY,
  };
  const size = SIZES.find((candidate) => {
    const lines = wrap(runs, safe.width, candidate, regular, bold);
    return lines.length * candidate * LINE_GAP <= safe.height;
  }) ?? SIZES[SIZES.length - 1];
  const lines = wrap(runs, safe.width, size, regular, bold);
  const lineHeight = size * LINE_GAP;
  const blockHeight = lines.length * lineHeight;
  let baseline = safe.bottom + (safe.height + blockHeight) / 2 - size;

  for (const line of lines) {
    const lineWidth = line.reduce((sum, token) => sum + measure(token, size, regular, bold), 0);
    let x = safe.x + (safe.width - lineWidth) / 2;
    for (const token of line) {
      page.drawText(token.text, {
        x,
        y: baseline,
        size,
        font: token.bold ? bold : regular,
        color: INK,
      });
      x += measure(token, size, regular, bold);
    }
    baseline -= lineHeight;
  }

  return pdf.save();
}

function loadAssets(): Promise<Assets> {
  assets ??= Promise.all([
    readFile(assetPath('certificado.png')),
    readFile(assetPath('Poppins-Regular.ttf')),
    readFile(assetPath('Poppins-Bold.ttf')),
  ]).then(([png, regular, bold]) => ({ png, regular, bold }));
  return assets;
}

function assetPath(name: string): string {
  return join(dirname(fileURLToPath(import.meta.url)), 'assets', name);
}

function wrap(runs: TextRun[], maxWidth: number, size: number, regular: PDFFont, bold: PDFFont): TextRun[][] {
  const lines: TextRun[][] = [];
  let current: TextRun[] = [];
  let width = 0;

  const commit = () => {
    while (current.length > 0 && current[current.length - 1].text === ' ') current.pop();
    if (current.length > 0) lines.push(current);
    current = [];
    width = 0;
  };

  for (const atom of atoms(runs)) {
    if (atom.text === ' ') {
      if (current.length === 0) continue;
      const space = measure(atom, size, regular, bold);
      if (width + space > maxWidth) commit();
      else {
        current.push(atom);
        width += space;
      }
      continue;
    }

    for (const piece of splitWide(atom, size, regular, bold, maxWidth)) {
      const pieceWidth = measure(piece, size, regular, bold);
      if (width + pieceWidth > maxWidth && current.length > 0) commit();
      current.push(piece);
      width += pieceWidth;
    }
  }
  commit();
  return lines.length > 0 ? lines : [[{ text: '', bold: false }]];
}

function atoms(runs: TextRun[]): TextRun[] {
  const out: TextRun[] = [];
  for (const run of runs) {
    for (const part of run.text.split(/(\s+)/)) {
      if (!part) continue;
      out.push(/^\s+$/.test(part) ? { text: ' ', bold: false } : { text: part, bold: run.bold });
    }
  }
  return out;
}

function splitWide(token: TextRun, size: number, regular: PDFFont, bold: PDFFont, maxWidth: number): TextRun[] {
  if (measure(token, size, regular, bold) <= maxWidth) return [token];
  const pieces: TextRun[] = [];
  let chunk = '';
  for (const char of token.text) {
    const next = chunk + char;
    if (chunk && measure({ text: next, bold: token.bold }, size, regular, bold) > maxWidth) {
      pieces.push({ text: chunk, bold: token.bold });
      chunk = char;
    } else {
      chunk = next;
    }
  }
  if (chunk) pieces.push({ text: chunk, bold: token.bold });
  return pieces;
}

function measure(token: TextRun, size: number, regular: PDFFont, bold: PDFFont): number {
  return (token.bold ? bold : regular).widthOfTextAtSize(token.text, size);
}
