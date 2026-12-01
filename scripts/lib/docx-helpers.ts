/**
 * Mise en forme Word commune aux documents generes (documentation API, dictionnaire de donnees).
 */
import {
  AlignmentType,
  BorderStyle,
  HeadingLevel,
  PageBreak,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";

export const HEADER_FILL = "1F4E79";
const border = { style: BorderStyle.SINGLE, size: 4, color: "BFBFBF" };
const cellBorders = { top: border, bottom: border, left: border, right: border };

export function cell(text: string, header = false) {
  return new TableCell({
    borders: cellBorders,
    margins: { top: 60, bottom: 60, left: 100, right: 100 },
    ...(header && { shading: { type: ShadingType.CLEAR, color: "auto", fill: HEADER_FILL } }),
    children: [
      new Paragraph({
        children: [new TextRun({ text, size: 18, bold: header, color: header ? "FFFFFF" : "000000" })],
      }),
    ],
  });
}

export function table(headers: string[], rows: string[][]) {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({ tableHeader: true, children: headers.map((h) => cell(h, true)) }),
      ...rows.map((row) => new TableRow({ children: row.map((value) => cell(value)) })),
    ],
  });
}

export const heading = (text: string, level: (typeof HeadingLevel)[keyof typeof HeadingLevel]) =>
  new Paragraph({ text, heading: level, spacing: { before: 240, after: 120 } });

export const para = (text: string) =>
  new Paragraph({ children: [new TextRun(text)], spacing: { after: 100 } });

export const bullet = (text: string) => new Paragraph({ text, bullet: { level: 0 } });

export const code = (text: string) =>
  new Paragraph({
    shading: { type: ShadingType.CLEAR, color: "auto", fill: "F2F2F2" },
    spacing: { after: 120 },
    children: [new TextRun({ text, font: "Consolas", size: 18 })],
  });

export const label = (text: string) =>
  new Paragraph({ spacing: { before: 120, after: 60 }, children: [new TextRun({ text, bold: true })] });

/** Page de titre : nom du projet, titre du document, ligne de version, mention de generation. */
export function titlePage(options: { title: string; versionLine: string; note: string }) {
  return [
    new Paragraph({ spacing: { before: 2400 } }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: "HydrO'Alerte CI", bold: true, size: 56, color: HEADER_FILL })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 400 },
      children: [new TextRun({ text: options.title, size: 36 })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: options.versionLine, size: 24 })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 600 },
      children: [new TextRun({ text: options.note, italics: true, size: 20 })],
    }),
    new Paragraph({ children: [new PageBreak()] }),
  ];
}
