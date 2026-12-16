import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb, type PDFFont } from 'pdf-lib';
import type { TextRun } from './certificate-text.js';

const INK = rgb(0x33 / 255, 0, 0x43 / 255);
const PAGE_WIDTH = 842;
const PAGE_HEIGHT = 595;
// O exemplo impresso usa 12 pt com 21 pt entre as linhas, no miolo da arte.
const SIZES = [12, 11, 10, 9];
const LINE_FACTOR = 21 / 12;
const BAND = { x: 114, width: 614, top: 448, bottom: 318, center: 351 };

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
  const page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  page.drawImage(png, { x: 0, y: 0, width: PAGE_WIDTH, height: PAGE_HEIGHT });

  const fitted = fitText(runs, regular, bold);
  let baseline = firstBaseline(fitted.lines.length, fitted.size, fitted.lineHeight);
  const { size, lineHeight, lines } = fitted;

  for (const line of lines) {
    const lineWidth = line.reduce((sum, token) => sum + measure(token, size, regular, bold), 0);
    let x = BAND.x + (BAND.width - lineWidth) / 2;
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

function fitText(runs: TextRun[], regular: PDFFont, bold: PDFFont) {
  const room = BAND.top - BAND.bottom;
  for (const size of SIZES) {
    const lineHeight = size * LINE_FACTOR;
    const lines = wrap(runs, BAND.width, size, regular, bold);
    if (lines.length * lineHeight <= room) return { size, lineHeight, lines };
  }
  const size = SIZES[SIZES.length - 1];
  const lineHeight = size * LINE_FACTOR;
  return { size, lineHeight, lines: wrap(runs, BAND.width, size, regular, bold) };
}

function firstBaseline(lineCount: number, size: number, lineHeight: number): number {
  let first = BAND.center + ((lineCount - 1) * lineHeight) / 2;
  const topLimit = BAND.top - size;
  const last = () => first - (lineCount - 1) * lineHeight;
  if (first > topLimit) first = topLimit;
  if (last() < BAND.bottom) first += BAND.bottom - last();
  return first;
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
      if (width + pieceWidth > maxWidth && current.length > 0) {
        const carried = takeOpeningQuote(current);
        width -= carried.reduce((sum, token) => sum + measure(token, size, regular, bold), 0);
        commit();
        for (const token of carried) {
          if (token.text === ' ') continue;
          current.push(token);
          width += measure(token, size, regular, bold);
        }
      }
      current.push(piece);
      width += pieceWidth;
    }
  }
  commit();
  return lines.length > 0 ? lines : [[{ text: '', bold: false }]];
}

function takeOpeningQuote(current: TextRun[]): TextRun[] {
  const carried: TextRun[] = [];
  while (current.length > 0) {
    const last = current[current.length - 1];
    if (last.text !== ' ' && last.text !== '“' && last.text !== '"') break;
    carried.unshift(current.pop()!);
  }
  return carried;
}

function atoms(runs: TextRun[]): TextRun[] {
  const out: TextRun[] = [];
  for (const run of runs) {
    if (run.bold) {
      if (run.text) out.push(run);
      continue;
    }
    for (const part of run.text.split(/(\s+)/)) {
      if (!part) continue;
      out.push(/^\s+$/.test(part) ? { text: ' ', bold: false } : { text: part, bold: false });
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
