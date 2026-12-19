import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type RGB } from 'pdf-lib';
import type { DecisionReportData } from './decision-report';

const PAGE_WIDTH = 595.28; // A4 portrait width (pt)
const PAGE_HEIGHT = 841.89; // A4 portrait height (pt)
const MARGIN_X = 44;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2;
const TOP_START_Y = PAGE_HEIGHT - 56;
const BOTTOM_LIMIT_Y = 54;

const COLORS = {
  brandIndigo: rgb(0.29, 0.25, 0.78),
  brandLight: rgb(0.94, 0.95, 0.99),
  textDark: rgb(0.11, 0.13, 0.18),
  textMuted: rgb(0.39, 0.43, 0.51),
  textLight: rgb(0.55, 0.59, 0.65),
  border: rgb(0.84, 0.87, 0.91),
  rowStripe: rgb(0.97, 0.98, 0.99),
  tableHeaderBg: rgb(0.93, 0.94, 0.97),
  amberBg: rgb(0.99, 0.97, 0.91),
  amberBorder: rgb(0.92, 0.76, 0.4),
  greenBg: rgb(0.93, 0.98, 0.95),
  greenText: rgb(0.08, 0.45, 0.25),
  purpleBg: rgb(0.96, 0.94, 0.99),
  purpleText: rgb(0.38, 0.15, 0.62),
  redText: rgb(0.68, 0.15, 0.15),
  white: rgb(1, 1, 1),
};

/**
 * Standard PDF Helvetica uses WinAnsi encoding (single-byte Latin-1).
 * Normalize common punctuation and strip unsupported glyphs/emojis so
 * pdf-lib never throws an encoding error on arbitrary user content.
 */
export function sanitizePdfText(raw: string | null | undefined): string {
  if (!raw) return '';
  const replaced = raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u2022/g, '*')
    .replace(/\u2192/g, '->')
    .replace(/\u2190/g, '<-')
    .replace(/\t/g, '  ');

  let out = '';
  for (const ch of replaced) {
    const code = ch.codePointAt(0) ?? 0;
    if (ch === '\n' || (code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff)) {
      out += ch;
    }
  }
  return out.replace(/ +$/gm, '').trimEnd();
}

function wrapTextToLines(
  text: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number
): string[] {
  const safe = sanitizePdfText(text);
  if (!safe) return [''];

  const paragraphs = safe.split('\n');
  const allLines: string[] = [];

  for (const paragraph of paragraphs) {
    const trimmedParagraph = paragraph.trim();
    if (!trimmedParagraph) {
      allLines.push('');
      continue;
    }

    const words = trimmedParagraph.split(/\s+/);
    let currentLine = '';

    for (const word of words) {
      const candidate = currentLine ? `${currentLine} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
        currentLine = candidate;
        continue;
      }

      if (currentLine) {
        allLines.push(currentLine);
        currentLine = '';
      }

      // Break oversized tokens (e.g. long URLs) safely by character width.
      if (font.widthOfTextAtSize(word, fontSize) <= maxWidth) {
        currentLine = word;
      } else {
        let chunk = '';
        for (const ch of word) {
          const nextChunk = chunk + ch;
          if (font.widthOfTextAtSize(nextChunk, fontSize) > maxWidth && chunk) {
            allLines.push(chunk);
            chunk = ch;
          } else {
            chunk = nextChunk;
          }
        }
        currentLine = chunk;
      }
    }

    if (currentLine) {
      allLines.push(currentLine);
    }
  }

  return allLines.length > 0 ? allLines : [''];
}

interface TableColumn {
  header: string;
  width: number;
  align?: 'left' | 'center' | 'right';
}

class PdfReportBuilder {
  readonly doc: PDFDocument;
  readonly fontRegular: PDFFont;
  readonly fontBold: PDFFont;
  readonly fontItalic: PDFFont;
  readonly pages: PDFPage[] = [];
  private page!: PDFPage;
  private y = TOP_START_Y;
  private readonly reportMeta: {
    title: string;
    workspace: string;
    generatedAt: string;
  };

  constructor(
    doc: PDFDocument,
    fontRegular: PDFFont,
    fontBold: PDFFont,
    fontItalic: PDFFont,
    meta: { title: string; workspace: string; generatedAt: string }
  ) {
    this.doc = doc;
    this.fontRegular = fontRegular;
    this.fontBold = fontBold;
    this.fontItalic = fontItalic;
    this.reportMeta = meta;
    this.addPage();
  }

  addPage(): void {
    this.page = this.doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    this.pages.push(this.page);
    this.y = TOP_START_Y;
  }

  ensureSpace(requiredHeight: number): void {
    if (this.y - requiredHeight < BOTTOM_LIMIT_Y) {
      this.addPage();
    }
  }

  drawCoverHeader(report: DecisionReportData): void {
    // Top branding banner
    const bannerHeight = 56;
    this.page.drawRectangle({
      x: MARGIN_X,
      y: this.y - bannerHeight,
      width: CONTENT_WIDTH,
      height: bannerHeight,
      color: COLORS.brandIndigo,
    });

    this.page.drawText(sanitizePdfText(report.brandName.toUpperCase()), {
      x: MARGIN_X + 14,
      y: this.y - 21,
      size: 10,
      font: this.fontBold,
      color: rgb(0.84, 0.87, 1),
    });

    this.page.drawText(sanitizePdfText(report.reportTitle), {
      x: MARGIN_X + 14,
      y: this.y - 40,
      size: 16,
      font: this.fontBold,
      color: COLORS.white,
    });

    const genLabel = `Generated: ${sanitizePdfText(report.generatedAtFormatted)}`;
    const genWidth = this.fontRegular.widthOfTextAtSize(genLabel, 8.5);
    this.page.drawText(genLabel, {
      x: MARGIN_X + CONTENT_WIDTH - 14 - genWidth,
      y: this.y - 22,
      size: 8.5,
      font: this.fontRegular,
      color: rgb(0.88, 0.9, 1),
    });

    const wsBadge = `Workspace: ${sanitizePdfText(report.workspaceName)}`;
    const wsWidth = this.fontBold.widthOfTextAtSize(wsBadge, 8.5);
    this.page.drawText(wsBadge, {
      x: MARGIN_X + CONTENT_WIDTH - 14 - wsWidth,
      y: this.y - 38,
      size: 8.5,
      font: this.fontBold,
      color: COLORS.white,
    });

    this.y -= bannerHeight + 16;

    // Decision Title
    this.drawWrappedText(report.decisionTitle, {
      font: this.fontBold,
      fontSize: 16,
      lineHeight: 21,
      color: COLORS.textDark,
    });
    this.y -= 6;

    // Metadata strip
    const metaItems = [
      `Decision ID: #${report.decisionId}`,
      `Status: ${report.overview.statusLabel}`,
      `Created: ${report.createdAtFormatted}`,
      `Creator: ${report.overview.creatorName}`,
    ];
    this.drawWrappedText(metaItems.join('   |   '), {
      font: this.fontRegular,
      fontSize: 9,
      lineHeight: 13,
      color: COLORS.textMuted,
    });
    this.y -= 8;

    // Decision Description Box
    this.drawCalloutBox('Decision Description', report.decisionDescription, {
      bg: COLORS.rowStripe,
      border: COLORS.border,
      titleColor: COLORS.textMuted,
    });
  }

  drawSectionHeading(title: string): void {
    this.ensureSpace(44);
    this.y -= 8;

    this.page.drawRectangle({
      x: MARGIN_X,
      y: this.y - 14,
      width: 4,
      height: 15,
      color: COLORS.brandIndigo,
    });

    this.page.drawText(sanitizePdfText(title), {
      x: MARGIN_X + 10,
      y: this.y - 11,
      size: 12,
      font: this.fontBold,
      color: COLORS.textDark,
    });

    this.page.drawLine({
      start: { x: MARGIN_X, y: this.y - 19 },
      end: { x: MARGIN_X + CONTENT_WIDTH, y: this.y - 19 },
      thickness: 0.75,
      color: COLORS.border,
    });

    this.y -= 28;
  }

  drawSubheading(text: string): void {
    this.ensureSpace(24);
    this.page.drawText(sanitizePdfText(text), {
      x: MARGIN_X,
      y: this.y - 10,
      size: 10,
      font: this.fontBold,
      color: COLORS.textDark,
    });
    this.y -= 16;
  }

  drawWrappedText(
    text: string,
    opts: {
      font?: PDFFont;
      fontSize?: number;
      lineHeight?: number;
      color?: RGB;
      indent?: number;
    } = {}
  ): void {
    const font = opts.font ?? this.fontRegular;
    const fontSize = opts.fontSize ?? 9.5;
    const lineHeight = opts.lineHeight ?? 13.5;
    const color = opts.color ?? COLORS.textDark;
    const indent = opts.indent ?? 0;

    const lines = wrapTextToLines(text, font, fontSize, CONTENT_WIDTH - indent);
    for (const line of lines) {
      this.ensureSpace(lineHeight + 2);
      if (line) {
        this.page.drawText(line, {
          x: MARGIN_X + indent,
          y: this.y - fontSize,
          size: fontSize,
          font,
          color,
        });
      }
      this.y -= lineHeight;
    }
  }

  drawBulletList(
    items: string[],
    emptyText: string,
    opts: { indent?: number; fontSize?: number } = {}
  ): void {
    const indent = opts.indent ?? 8;
    const fontSize = opts.fontSize ?? 9;
    const lineHeight = 13;

    if (items.length === 0) {
      this.drawWrappedText(emptyText, {
        font: this.fontItalic,
        fontSize,
        lineHeight,
        color: COLORS.textMuted,
        indent,
      });
      this.y -= 4;
      return;
    }

    for (const item of items) {
      const lines = wrapTextToLines(
        item,
        this.fontRegular,
        fontSize,
        CONTENT_WIDTH - indent - 12
      );
      for (let i = 0; i < lines.length; i++) {
        this.ensureSpace(lineHeight + 2);
        if (i === 0) {
          this.page.drawText('-', {
            x: MARGIN_X + indent,
            y: this.y - fontSize,
            size: fontSize,
            font: this.fontBold,
            color: COLORS.brandIndigo,
          });
        }
        if (lines[i]) {
          this.page.drawText(lines[i], {
            x: MARGIN_X + indent + 11,
            y: this.y - fontSize,
            size: fontSize,
            font: this.fontRegular,
            color: COLORS.textDark,
          });
        }
        this.y -= lineHeight;
      }
      this.y -= 2;
    }
  }

  drawCalloutBox(
    label: string,
    body: string,
    style: { bg?: RGB; border?: RGB; titleColor?: RGB } = {}
  ): void {
    const fontSize = 9;
    const lineHeight = 13;
    const paddingX = 10;
    const paddingY = 8;
    const lines = wrapTextToLines(
      body,
      this.fontRegular,
      fontSize,
      CONTENT_WIDTH - paddingX * 2
    );
    const boxHeight = paddingY * 2 + 14 + lines.length * lineHeight;

    // If a callout exceeds usable single-page height, fall back to flowing text across pages.
    if (boxHeight > TOP_START_Y - BOTTOM_LIMIT_Y - 24) {
      this.drawSubheading(label);
      this.drawWrappedText(body, { fontSize, lineHeight });
      this.y -= 6;
      return;
    }

    this.ensureSpace(boxHeight + 6);
    const boxBottomY = this.y - boxHeight;

    this.page.drawRectangle({
      x: MARGIN_X,
      y: boxBottomY,
      width: CONTENT_WIDTH,
      height: boxHeight,
      color: style.bg ?? COLORS.rowStripe,
      borderColor: style.border ?? COLORS.border,
      borderWidth: 0.75,
    });

    this.page.drawText(sanitizePdfText(label), {
      x: MARGIN_X + paddingX,
      y: this.y - paddingY - 8,
      size: 8.5,
      font: this.fontBold,
      color: style.titleColor ?? COLORS.brandIndigo,
    });

    let lineY = this.y - paddingY - 22;
    for (const line of lines) {
      if (line) {
        this.page.drawText(line, {
          x: MARGIN_X + paddingX,
          y: lineY,
          size: fontSize,
          font: this.fontRegular,
          color: COLORS.textDark,
        });
      }
      lineY -= lineHeight;
    }

    this.y = boxBottomY - 8;
  }

  drawKeyValueGrid(pairs: { label: string; value: string }[]): void {
    const colWidth = CONTENT_WIDTH / 2;
    const cellPadX = 8;
    const cellPadY = 6;
    const labelSize = 8;
    const valueSize = 9.5;
    const lineHeight = 13;

    for (let i = 0; i < pairs.length; i += 2) {
      const left = pairs[i];
      const right = pairs[i + 1];

      const leftLines = wrapTextToLines(
        left.value,
        this.fontBold,
        valueSize,
        colWidth - cellPadX * 2
      );
      const rightLines = right
        ? wrapTextToLines(
            right.value,
            this.fontBold,
            valueSize,
            colWidth - cellPadX * 2
          )
        : [];
      const maxLines = Math.max(1, leftLines.length, rightLines.length);
      const rowHeight = cellPadY * 2 + 11 + maxLines * lineHeight;

      this.ensureSpace(rowHeight + 2);
      const rowBottomY = this.y - rowHeight;

      const cells = right ? [left, right] : [left];
      cells.forEach((cell, idx) => {
        const cellX = MARGIN_X + idx * colWidth;
        const cellW = right ? colWidth : CONTENT_WIDTH;
        const lines = idx === 0 ? leftLines : rightLines;

        this.page.drawRectangle({
          x: cellX,
          y: rowBottomY,
          width: cellW,
          height: rowHeight,
          color: COLORS.white,
          borderColor: COLORS.border,
          borderWidth: 0.6,
        });

        this.page.drawText(sanitizePdfText(cell.label.toUpperCase()), {
          x: cellX + cellPadX,
          y: this.y - cellPadY - 7,
          size: labelSize,
          font: this.fontRegular,
          color: COLORS.textMuted,
        });

        let vy = this.y - cellPadY - 20;
        for (const l of lines) {
          if (l) {
            this.page.drawText(l, {
              x: cellX + cellPadX,
              y: vy,
              size: valueSize,
              font: this.fontBold,
              color: COLORS.textDark,
            });
          }
          vy -= lineHeight;
        }
      });

      this.y = rowBottomY;
    }

    this.y -= 10;
  }

  drawTable(columns: TableColumn[], rows: string[][]): void {
    const headerFontSize = 8.5;
    const cellFontSize = 8.5;
    const lineHeight = 11.5;
    const padX = 6;
    const padY = 6;
    const headerHeight = 22;

    const drawHeaderRow = () => {
      this.ensureSpace(headerHeight + 22);
      const rowBottom = this.y - headerHeight;
      let cursorX = MARGIN_X;

      for (const col of columns) {
        this.page.drawRectangle({
          x: cursorX,
          y: rowBottom,
          width: col.width,
          height: headerHeight,
          color: COLORS.tableHeaderBg,
          borderColor: COLORS.border,
          borderWidth: 0.6,
        });

        const text = sanitizePdfText(col.header);
        const textWidth = this.fontBold.widthOfTextAtSize(text, headerFontSize);
        let textX = cursorX + padX;
        if (col.align === 'center') {
          textX = cursorX + (col.width - textWidth) / 2;
        } else if (col.align === 'right') {
          textX = cursorX + col.width - padX - textWidth;
        }

        this.page.drawText(text, {
          x: Math.max(cursorX + 2, textX),
          y: rowBottom + 7,
          size: headerFontSize,
          font: this.fontBold,
          color: COLORS.textDark,
        });
        cursorX += col.width;
      }

      this.y = rowBottom;
    };

    drawHeaderRow();

    for (let rIdx = 0; rIdx < rows.length; rIdx++) {
      const row = rows[rIdx];
      const wrappedCells = columns.map((col, cIdx) =>
        wrapTextToLines(
          row[cIdx] ?? '',
          this.fontRegular,
          cellFontSize,
          Math.max(20, col.width - padX * 2)
        )
      );
      const maxLines = Math.max(1, ...wrappedCells.map((lines) => lines.length));
      const rowHeight = padY * 2 + maxLines * lineHeight;

      if (this.y - rowHeight < BOTTOM_LIMIT_Y) {
        this.addPage();
        drawHeaderRow();
      }

      const rowBottom = this.y - rowHeight;
      let cursorX = MARGIN_X;

      for (let cIdx = 0; cIdx < columns.length; cIdx++) {
        const col = columns[cIdx];
        const lines = wrappedCells[cIdx];

        this.page.drawRectangle({
          x: cursorX,
          y: rowBottom,
          width: col.width,
          height: rowHeight,
          color: rIdx % 2 === 1 ? COLORS.rowStripe : COLORS.white,
          borderColor: COLORS.border,
          borderWidth: 0.6,
        });

        let textY = this.y - padY - cellFontSize;
        for (const line of lines) {
          if (line) {
            const lineWidth = this.fontRegular.widthOfTextAtSize(line, cellFontSize);
            let textX = cursorX + padX;
            if (col.align === 'center') {
              textX = cursorX + (col.width - lineWidth) / 2;
            } else if (col.align === 'right') {
              textX = cursorX + col.width - padX - lineWidth;
            }
            this.page.drawText(line, {
              x: Math.max(cursorX + 2, textX),
              y: textY,
              size: cellFontSize,
              font: this.fontRegular,
              color: COLORS.textDark,
            });
          }
          textY -= lineHeight;
        }

        cursorX += col.width;
      }

      this.y = rowBottom;
    }

    this.y -= 10;
  }

  addSpace(points: number): void {
    this.y -= points;
  }

  applyRunningHeadersAndFooters(): void {
    const totalPages = this.pages.length;
    const shortTitle =
      this.reportMeta.title.length > 56
        ? `${this.reportMeta.title.slice(0, 53)}...`
        : this.reportMeta.title;

    for (let i = 0; i < totalPages; i++) {
      const p = this.pages[i];
      const pageNum = i + 1;

      // Running header on continuation pages (page 2+)
      if (i > 0) {
        p.drawText(
          sanitizePdfText(`${this.reportMeta.workspace}  |  ${shortTitle}`),
          {
            x: MARGIN_X,
            y: PAGE_HEIGHT - 30,
            size: 8,
            font: this.fontRegular,
            color: COLORS.textMuted,
          }
        );

        const brandTag = 'Decide Together - Decision Report';
        const brandW = this.fontBold.widthOfTextAtSize(brandTag, 8);
        p.drawText(brandTag, {
          x: MARGIN_X + CONTENT_WIDTH - brandW,
          y: PAGE_HEIGHT - 30,
          size: 8,
          font: this.fontBold,
          color: COLORS.brandIndigo,
        });

        p.drawLine({
          start: { x: MARGIN_X, y: PAGE_HEIGHT - 36 },
          end: { x: MARGIN_X + CONTENT_WIDTH, y: PAGE_HEIGHT - 36 },
          thickness: 0.5,
          color: COLORS.border,
        });
      }

      // Running footer on every page
      p.drawLine({
        start: { x: MARGIN_X, y: 38 },
        end: { x: MARGIN_X + CONTENT_WIDTH, y: 38 },
        thickness: 0.5,
        color: COLORS.border,
      });

      p.drawText(
        sanitizePdfText(
          `Generated ${this.reportMeta.generatedAt} | Aggregate reporting only (Secret Ballot protected)`
        ),
        {
          x: MARGIN_X,
          y: 26,
          size: 7.5,
          font: this.fontRegular,
          color: COLORS.textLight,
        }
      );

      const pageLabel = `Page ${pageNum} of ${totalPages}`;
      const pageLabelW = this.fontBold.widthOfTextAtSize(pageLabel, 8);
      p.drawText(pageLabel, {
        x: MARGIN_X + CONTENT_WIDTH - pageLabelW,
        y: 26,
        size: 8,
        font: this.fontBold,
        color: COLORS.textMuted,
      });
    }
  }
}

export async function generateDecisionReportPdf(
  report: DecisionReportData
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(sanitizePdfText(`${report.decisionTitle} - ${report.reportTitle}`));
  pdfDoc.setAuthor(sanitizePdfText(report.brandName));
  pdfDoc.setSubject(sanitizePdfText(`Workspace: ${report.workspaceName}`));
  pdfDoc.setCreator('Decide Together Decision Reporting Engine');

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontItalic = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);

  const builder = new PdfReportBuilder(pdfDoc, fontRegular, fontBold, fontItalic, {
    title: report.decisionTitle,
    workspace: report.workspaceName,
    generatedAt: report.generatedAtFormatted,
  });

  // Section A: Report Header
  builder.drawCoverHeader(report);

  // Section B: Decision Overview
  builder.drawSectionHeading('1. Decision Overview');
  builder.drawKeyValueGrid([
    { label: 'Current Status', value: report.overview.statusLabel },
    { label: 'Decision Creator', value: report.overview.creatorName },
    { label: 'Workspace', value: report.workspaceName },
    { label: 'Deadline', value: report.overview.deadlineFormatted },
    { label: 'Total Options', value: String(report.overview.optionsCount) },
    {
      label: 'Evidence & Points',
      value: `${report.overview.evidenceCount} Evidence | ${report.overview.prosCount} Pros | ${report.overview.consCount} Cons`,
    },
  ]);

  if (report.overview.optionLabels.length > 0) {
    builder.drawWrappedText(
      `Available Options: ${report.overview.optionLabels.join(', ')}`,
      { fontSize: 9, color: COLORS.textMuted }
    );
    builder.addSpace(6);
  }

  // Section C: Options Comparison
  builder.drawSectionHeading('2. Options Comparison');
  if (report.optionsComparison.length === 0) {
    builder.drawWrappedText('No options have been added to this decision yet.', {
      font: fontItalic,
      color: COLORS.textMuted,
    });
    builder.addSpace(8);
  } else {
    builder.drawTable(
      [
        { header: 'Option', width: 153, align: 'left' },
        { header: 'Votes', width: 52, align: 'center' },
        { header: 'Share', width: 54, align: 'center' },
        { header: 'Pros', width: 44, align: 'center' },
        { header: 'Cons', width: 44, align: 'center' },
        { header: 'Evidence Summary', width: 160, align: 'left' },
      ],
      report.optionsComparison.map((opt) => {
        const tag = opt.isFinalizedSelection
          ? ' [Finalized]'
          : opt.isTiedLeader
            ? ' [Tied]'
            : opt.isLeading
              ? ' [Leading]'
              : '';
        return [
          `${opt.label}${tag}`,
          String(opt.votes),
          `${opt.percentage}%`,
          String(opt.prosCount),
          String(opt.consCount),
          opt.relatedEvidenceSummary,
        ];
      })
    );

    builder.drawSubheading('Option Trade-Offs (Pros & Cons Details)');
    for (const opt of report.optionsComparison) {
      builder.ensureSpace(44);
      builder.drawWrappedText(
        `${opt.label} — ${opt.votes} vote(s) (${opt.percentage}%), ${opt.prosCount} pro(s), ${opt.consCount} con(s)`,
        { font: fontBold, fontSize: 9.5, color: COLORS.brandIndigo }
      );
      if (opt.description) {
        builder.drawWrappedText(`Description: ${opt.description}`, {
          fontSize: 8.5,
          indent: 8,
          color: COLORS.textMuted,
        });
      }
      builder.drawWrappedText('Pros:', {
        font: fontBold,
        fontSize: 8.5,
        indent: 8,
        color: COLORS.greenText,
      });
      builder.drawBulletList(opt.prosDetails, 'No pros recorded.', { indent: 14, fontSize: 8.5 });
      builder.drawWrappedText('Cons:', {
        font: fontBold,
        fontSize: 8.5,
        indent: 8,
        color: COLORS.redText,
      });
      builder.drawBulletList(opt.consDetails, 'No cons recorded.', { indent: 14, fontSize: 8.5 });
      builder.addSpace(4);
    }
  }

  // Section D: Voting Results
  builder.drawSectionHeading('3. Voting Results & Participation');
  builder.drawTable(
    [
      { header: 'Voting Metric', width: 230, align: 'left' },
      { header: 'Recorded Value', width: CONTENT_WIDTH - 230, align: 'left' },
    ],
    [
      ['Voting Outcome', `${report.votingResults.resultHeadline} — ${report.votingResults.votingResultSummary}`],
      [
        'Eligible Workspace Participants',
        report.votingResults.eligibleMembers !== null
          ? String(report.votingResults.eligibleMembers)
          : 'Unavailable',
      ],
      ['Participants Who Voted', String(report.votingResults.membersVoted)],
      [
        'Participants Who Did Not Vote',
        report.votingResults.membersNotVoted !== null
          ? String(report.votingResults.membersNotVoted)
          : 'Unavailable',
      ],
      [
        'Participation Percentage',
        report.votingResults.participationPercentage !== null
          ? `${report.votingResults.participationPercentage}%`
          : 'Unavailable',
      ],
      [
        'Total Recorded Votes',
        report.votingResults.legacyVotesCount > 0
          ? `${report.votingResults.totalCombinedVotes} (includes ${report.votingResults.legacyVotesCount} preserved historical votes)`
          : String(report.votingResults.totalCombinedVotes),
      ],
    ]
  );

  builder.drawCalloutBox('Secret-Ballot Privacy Notice', report.votingResults.privacyNotice, {
    bg: COLORS.brandLight,
    border: COLORS.border,
    titleColor: COLORS.brandIndigo,
  });

  // Section E: Evidence Summary
  builder.drawSectionHeading('4. Evidence Summary');
  builder.drawWrappedText(
    `${report.evidenceSummary.coverageLabel}: ${report.evidenceSummary.coverageNote}`,
    { fontSize: 9, color: COLORS.textMuted }
  );
  builder.addSpace(6);

  if (report.evidenceSummary.items.length === 0) {
    builder.drawWrappedText('No supporting evidence has been attached to this decision.', {
      font: fontItalic,
      color: COLORS.textMuted,
    });
    builder.addSpace(8);
  } else {
    for (const ev of report.evidenceSummary.items) {
      builder.ensureSpace(48);
      builder.drawWrappedText(`${ev.title} (Added by ${ev.creatorName} on ${ev.createdAtFormatted})`, {
        font: fontBold,
        fontSize: 9.5,
      });
      builder.drawWrappedText(ev.description, {
        fontSize: 9,
        indent: 8,
        color: COLORS.textDark,
      });
      if (ev.associatedOptions.length > 0) {
        builder.drawWrappedText(
          `Associated option mentions: ${ev.associatedOptions.join(', ')}`,
          { font: fontItalic, fontSize: 8.5, indent: 8, color: COLORS.brandIndigo }
        );
      }
      if (ev.sourceUrls.length > 0) {
        builder.drawWrappedText('Source URLs:', {
          font: fontBold,
          fontSize: 8.5,
          indent: 8,
          color: COLORS.textMuted,
        });
        builder.drawBulletList(ev.sourceUrls, 'No URLs', { indent: 14, fontSize: 8 });
      } else {
        builder.drawWrappedText('Source URLs: None provided', {
          font: fontItalic,
          fontSize: 8.5,
          indent: 8,
          color: COLORS.textMuted,
        });
      }
      builder.addSpace(5);
    }
  }

  // Section F: Smart Insights
  builder.drawSectionHeading('5. Smart Insights (Analytical Suggestion)');
  builder.drawCalloutBox('Important Analytical Disclaimer', report.smartInsights.disclaimer, {
    bg: COLORS.amberBg,
    border: COLORS.amberBorder,
    titleColor: COLORS.textDark,
  });

  builder.drawWrappedText(report.smartInsights.headline, {
    font: fontBold,
    fontSize: 10.5,
    color: COLORS.brandIndigo,
  });
  if (report.smartInsights.leadingOptionLabel) {
    builder.drawWrappedText(
      `Leading / Suggested Focus Option: ${report.smartInsights.leadingOptionLabel}`,
      { font: fontBold, fontSize: 9, color: COLORS.textDark }
    );
  }
  builder.addSpace(4);

  builder.drawSubheading('Why It Leads');
  builder.drawBulletList(report.smartInsights.whyItLeads, 'No leading signals available.');

  builder.drawSubheading('Advantages');
  builder.drawBulletList(report.smartInsights.advantages, 'No advantages recorded.');

  builder.drawSubheading('Disadvantages');
  builder.drawBulletList(report.smartInsights.disadvantages, 'No disadvantages recorded.');

  builder.drawSubheading('Missing Information');
  builder.drawBulletList(
    report.smartInsights.missingInformation,
    'No major information gaps detected.'
  );

  builder.drawSubheading('Warnings');
  if (report.smartInsights.warnings.length === 0) {
    builder.drawBulletList([], 'No decision warnings triggered.');
  } else {
    builder.drawBulletList(
      report.smartInsights.warnings.map(
        (w) => `[${w.severity.toUpperCase()}] ${w.title}: ${w.description} (${w.conditionExplained})`
      ),
      ''
    );
  }

  // Section G: Final Decision
  builder.drawSectionHeading('6. Final Decision');
  if (report.finalDecision.loadError) {
    builder.drawCalloutBox('Finalization Data Notice', report.finalDecision.loadError, {
      bg: COLORS.amberBg,
      border: COLORS.amberBorder,
    });
  } else if (report.finalDecision.isFinalized) {
    builder.drawCalloutBox(
      `Finalized Outcome: ${report.finalDecision.winningOption ?? 'Selected Option'}`,
      `${report.finalDecision.explanation ?? ''}\n\nFinalized by: ${report.finalDecision.finalizedByName ?? 'Admin'} on ${report.finalDecision.finalizedAtFormatted ?? ''}`,
      {
        bg: COLORS.purpleBg,
        border: COLORS.border,
        titleColor: COLORS.purpleText,
      }
    );
  } else {
    builder.drawCalloutBox(
      `Status: ${report.finalDecision.statusLabel}`,
      report.finalDecision.summaryNote,
      {
        bg: COLORS.rowStripe,
        border: COLORS.border,
        titleColor: COLORS.textDark,
      }
    );
  }

  // Section H: Decision History
  builder.drawSectionHeading('7. Decision History Timeline');
  if (report.history.loadError) {
    builder.drawCalloutBox('History Notice', report.history.loadError, {
      bg: COLORS.amberBg,
      border: COLORS.amberBorder,
    });
  } else if (report.history.entries.length === 0) {
    builder.drawWrappedText('No decision history events have been recorded yet.', {
      font: fontItalic,
      color: COLORS.textMuted,
    });
  } else {
    builder.drawTable(
      [
        { header: 'Timestamp', width: 118, align: 'left' },
        { header: 'Event', width: 92, align: 'left' },
        { header: 'Actor', width: 92, align: 'left' },
        { header: 'Summary', width: CONTENT_WIDTH - 302, align: 'left' },
      ],
      report.history.entries.map((entry) => [
        entry.timestampFormatted,
        entry.categoryLabel,
        entry.actorName,
        entry.summary,
      ])
    );
  }

  builder.applyRunningHeadersAndFooters();
  return pdfDoc.save();
}
