import { jsPDF } from 'jspdf';
import { marked, type Tokens } from 'marked';

export interface CvPdfStyle {
  id: string;
  label: string;
  description: string;
  font: 'helvetica' | 'times';
  bodySize: number;
  headingSize: number;
  nameSize: number;
  marginX: number;
  marginTop: number;
  marginBottom: number;
  lineGap: number;
  color: [number, number, number];
  accent: [number, number, number];
  nameAlign: 'left' | 'center';
  uppercaseHeadings: boolean;
  ruleAfterHeading: boolean;
}

export const CV_PDF_STYLES: CvPdfStyle[] = [
  {
    id: 'classic',
    label: 'Classic',
    description: 'Serif type, centered name, ruled section headings',
    font: 'times',
    bodySize: 10.5,
    headingSize: 12,
    nameSize: 22,
    marginX: 56,
    marginTop: 54,
    marginBottom: 54,
    lineGap: 1.45,
    color: [24, 24, 24],
    accent: [30, 30, 30],
    nameAlign: 'center',
    uppercaseHeadings: true,
    ruleAfterHeading: true,
  },
  {
    id: 'modern',
    label: 'Modern',
    description: 'Sans-serif, accent headings, left-aligned name',
    font: 'helvetica',
    bodySize: 10,
    headingSize: 11.5,
    nameSize: 22,
    marginX: 46,
    marginTop: 46,
    marginBottom: 46,
    lineGap: 1.4,
    color: [28, 32, 38],
    accent: [15, 118, 110],
    nameAlign: 'left',
    uppercaseHeadings: true,
    ruleAfterHeading: false,
  },
  {
    id: 'compact',
    label: 'Compact',
    description: 'Tighter spacing to fit more on one page',
    font: 'helvetica',
    bodySize: 9.2,
    headingSize: 10.5,
    nameSize: 18,
    marginX: 34,
    marginTop: 34,
    marginBottom: 34,
    lineGap: 1.28,
    color: [0, 0, 0],
    accent: [0, 0, 0],
    nameAlign: 'left',
    uppercaseHeadings: false,
    ruleAfterHeading: false,
  },
];

export function cvFileSlug(title: string): string {
  return (title || 'cv').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'cv';
}

export function cvDocumentTitle(markdown: string, fallback = 'CV'): string {
  const heading = markdown.match(/^\s*#\s+(.+?)\s*#*\s*$/m)?.[1]?.replace(/[*_`]/g, '').trim();
  return heading || fallback;
}

export function sanitizePdfText(value: string): string {
  return value
    .replace(/[^\S ]+/g, ' ')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/[\u2018\u2019\u201a\u201b\u2032]/g, "'")
    .replace(/[\u201c\u201d\u201e\u201f\u2033]/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/\u00ad/g, '')
    .replace(/[^\u0020-\u007e\u00a0-\u00ff]/g, '')
    .replace(/\s+/g, ' ');
}

export function createCvPdf(markdown: string, styleId: string, title = 'CV'): Blob {
  const source = markdown.trim();
  if (!source) throw new Error('Write or generate CV content before downloading a PDF.');
  const style = CV_PDF_STYLES.find((candidate) => candidate.id === styleId) ?? CV_PDF_STYLES[0];

  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = style.marginX;
  const contentWidth = pageWidth - marginX * 2;
  let y = style.marginTop;

  doc.setProperties({ title, creator: 'InterviewForge', subject: 'CV' });

  function startLine(height: number): number {
    if (y + height > pageHeight - style.marginBottom) {
      doc.addPage();
      y = style.marginTop;
    }
    return y;
  }

  function writeBlock(
    text: string,
    size: number,
    fontStyle: 'normal' | 'bold' | 'italic' | 'bolditalic',
    lineHeight: number,
    color: [number, number, number],
    align: 'left' | 'center' = 'left',
    x = marginX,
    maxWidth = contentWidth,
    family: 'helvetica' | 'times' | 'courier' = style.font,
  ) {
    doc.setFont(family, fontStyle);
    doc.setFontSize(size);
    doc.setTextColor(...color);
    const lines = doc.splitTextToSize(text, maxWidth) as string[];
    for (const line of lines) {
      const lineTop = startLine(lineHeight);
      if (align === 'center') {
        const width = doc.getTextWidth(line);
        doc.text(line, x + (maxWidth - width) / 2, lineTop + size);
      } else {
        doc.text(line, x, lineTop + size);
      }
      y = lineTop + lineHeight;
    }
  }

  interface InlineLike {
    type?: string;
    text?: string;
    tokens?: InlineLike[];
  }

  interface StyledSegment {
    text: string;
    bold: boolean;
    italic: boolean;
    code: boolean;
    link: boolean;
    br?: boolean;
  }

  interface Word {
    text: string;
    spaceBefore: boolean;
    bold: boolean;
    italic: boolean;
    code: boolean;
    link: boolean;
    newline?: boolean;
  }

  function segments(tokens: InlineLike[], state = { bold: false, italic: false, code: false, link: false }): StyledSegment[] {
    const result: StyledSegment[] = [];
    for (const token of tokens) {
      if (!token) continue;
      const children = token.tokens?.length ? token.tokens : undefined;
      if (token.type === 'strong') {
        result.push(...segments(children ?? [{ type: 'text', text: token.text }], { ...state, bold: true }));
      } else if (token.type === 'em') {
        result.push(...segments(children ?? [{ type: 'text', text: token.text }], { ...state, italic: true }));
      } else if (token.type === 'codespan') {
        result.push({ text: token.text ?? '', ...state, code: true });
      } else if (token.type === 'link') {
        result.push(...segments(children ?? [{ type: 'text', text: token.text }], { ...state, link: true }));
      } else if (token.type === 'br') {
        result.push({ text: '', ...state, br: true });
      } else if (token.type === 'escape') {
        result.push({ text: token.text ?? '', ...state });
      } else if (token.type === 'image') {
        result.push({ text: token.text ?? '', ...state });
      } else if (token.type === 'html') {
        result.push({ text: (token.text ?? '').replace(/<[^>]+>/g, ''), ...state });
      } else if (children) {
        result.push(...segments(children, state));
      } else {
        result.push({ text: token.text ?? '', ...state });
      }
    }
    return result;
  }

  function words(tokens: InlineLike[]): Word[] {
    const result: Word[] = [];
    let pendingSpace = false;
    for (const segment of segments(tokens)) {
      if (segment.br) {
        result.push({ text: '', spaceBefore: false, bold: false, italic: false, code: false, link: false, newline: true });
        pendingSpace = false;
        continue;
      }
      for (const part of sanitizePdfText(segment.text).split(/(\s+)/)) {
        if (!part) continue;
        if (/^\s+$/.test(part)) {
          pendingSpace = true;
          continue;
        }
        result.push({
          text: part,
          spaceBefore: pendingSpace,
          bold: segment.bold,
          italic: segment.italic,
          code: segment.code,
          link: segment.link,
        });
        pendingSpace = false;
      }
    }
    return result;
  }

  function plainInline(tokens: InlineLike[] | undefined, fallback: string): string {
    const text = (tokens ?? [{ type: 'text', text: fallback }]).map((token) => {
      if (token.tokens?.length) return plainInline(token.tokens, token.text ?? '');
      if (token.type === 'html') return (token.text ?? '').replace(/<[^>]+>/g, '');
      if (token.type === 'br') return ' ';
      return token.text ?? '';
    }).join('');
    return sanitizePdfText(text).trim();
  }

  function splitToFit(text: string, maxWidth: number): string[] {
    const result: string[] = [];
    let current = '';
    for (const character of text) {
      if (current && doc.getTextWidth(current + character) > maxWidth) {
        result.push(current);
        current = character;
      } else {
        current += character;
      }
    }
    if (current) result.push(current);
    return result.length ? result : [text];
  }

  function writeInline(tokens: InlineLike[], xStart: number, maxWidth: number, size: number): void {
    const list = words(tokens);
    if (list.length === 0) return;
    const lineHeight = size * style.lineGap;
    let lineTop = startLine(lineHeight);
    let x = xStart;
    let lineHas = false;

    const advance = () => {
      lineTop += lineHeight;
      if (lineTop + lineHeight > pageHeight - style.marginBottom) {
        doc.addPage();
        lineTop = style.marginTop;
      }
      x = xStart;
      lineHas = false;
    };

    for (const word of list) {
      if (word.newline) {
        advance();
        continue;
      }
      const family = word.code ? 'courier' : style.font;
      const fontStyle = word.bold && word.italic ? 'bolditalic' : word.bold ? 'bold' : word.italic ? 'italic' : 'normal';
      const wordSize = word.code ? size - 0.6 : size;
      doc.setFont(family, fontStyle);
      doc.setFontSize(wordSize);
      const spaceWidth = doc.getTextWidth(' ');
      const wordWidth = doc.getTextWidth(word.text);
      const chunks = wordWidth > maxWidth ? splitToFit(word.text, maxWidth) : [word.text];
      const color: [number, number, number] = word.code || word.link ? style.accent : style.color;

      for (let index = 0; index < chunks.length; index++) {
        const piece = chunks[index];
        const pieceWidth = doc.getTextWidth(piece);
        let space = index === 0 && word.spaceBefore && lineHas ? spaceWidth : 0;
        if (x + space + pieceWidth > xStart + maxWidth && lineHas) {
          advance();
          space = 0;
          doc.setFont(family, fontStyle);
          doc.setFontSize(wordSize);
        }
        doc.setTextColor(...color);
        const drawX = x + space;
        doc.text(piece, drawX, lineTop + size);
        x = drawX + pieceWidth;
        lineHas = true;
      }
    }
    y = lineTop + lineHeight;
  }

  function renderList(list: Tokens.List, indent: number) {
    let number = typeof list.start === 'number' && list.start > 0 ? list.start : 1;
    for (const item of list.items) {
      const taskItem = item as unknown as { task?: boolean; checked?: boolean };
      const marker = taskItem.task ? (taskItem.checked ? '☑' : '☐') : list.ordered ? `${number++}.` : '•';
      doc.setFont(style.font, 'normal');
      doc.setFontSize(style.bodySize);
      const markerWidth = Math.max(doc.getTextWidth(marker) + 7, 13);
      const contentX = indent + markerWidth;
      let first = true;
      const children = (item.tokens ?? []) as Array<{ type?: string; text?: string; tokens?: InlineLike[]; items?: unknown }>;
      for (const child of children) {
        if (child.type === 'space') continue;
        if (child.type === 'list') {
          renderList(child as unknown as Tokens.List, contentX + 2);
          continue;
        }
        const inline = (child.tokens ?? [{ type: 'text', text: child.text ?? '' }]) as InlineLike[];
        if (first) {
          const lineHeight = style.bodySize * style.lineGap;
          const lineTop = startLine(lineHeight);
          doc.setFont(style.font, 'normal');
          doc.setFontSize(style.bodySize);
          doc.setTextColor(...style.accent);
          doc.text(marker, indent, lineTop + style.bodySize);
          first = false;
          writeInline(inline, contentX, marginX + contentWidth - contentX, style.bodySize);
        } else {
          y += style.bodySize * 0.18;
          writeInline(inline, contentX, marginX + contentWidth - contentX, style.bodySize);
        }
      }
      if (first) {
        const lineHeight = style.bodySize * style.lineGap;
        const lineTop = startLine(lineHeight);
        doc.setFont(style.font, 'normal');
        doc.setFontSize(style.bodySize);
        doc.setTextColor(...style.accent);
        doc.text(marker, indent, lineTop + style.bodySize);
        y = lineTop + lineHeight;
      }
      y += style.bodySize * 0.16;
    }
  }

  function renderHeading(depth: number, text: string, name: boolean) {
    if (name) {
      writeBlock(text, style.nameSize, 'bold', style.nameSize * 1.14, style.color, style.nameAlign);
      y += 4;
      doc.setDrawColor(...style.accent);
      if (style.id === 'modern') {
        doc.setLineWidth(2.2);
        doc.line(marginX, y, marginX + 72, y);
        y += 10;
      } else if (style.id === 'classic') {
        doc.setLineWidth(0.8);
        doc.line(marginX, y, marginX + contentWidth, y);
        y += 10;
      } else {
        y += 2;
      }
      return;
    }
    const size = depth >= 3 ? style.headingSize * 0.94 : style.headingSize;
    const label = style.uppercaseHeadings ? text.toUpperCase() : text;
    if (y > style.marginTop + 1) {
      doc.setFont(style.font, 'bold');
      doc.setFontSize(size);
      const headingLines = (doc.splitTextToSize(label, contentWidth) as string[]).length;
      const keepWithNext = style.bodySize * style.lineGap * 2;
      const needed = style.headingSize * 0.5 + headingLines * size * 1.22 + keepWithNext;
      if (y + needed > pageHeight - style.marginBottom) {
        doc.addPage();
        y = style.marginTop;
      } else {
        y += style.headingSize * 0.5;
      }
    }
    writeBlock(label, size, 'bold', size * 1.22, style.accent);
    if (style.ruleAfterHeading) {
      y += 2;
      doc.setDrawColor(...style.accent);
      doc.setLineWidth(0.6);
      doc.line(marginX, y, marginX + contentWidth, y);
      y += size * 0.38;
    } else {
      y += size * 0.2;
    }
  }

  interface TableCellLike {
    text?: string;
    tokens?: InlineLike[];
    align?: string | null;
  }

  function renderTable(token: { header?: TableCellLike[]; rows?: TableCellLike[][]; align?: Array<string | null> }) {
    const headerCells = token.header ?? [];
    const bodyRows = token.rows ?? [];
    const columnCount = Math.max(headerCells.length, ...bodyRows.map((row) => row.length));
    if (columnCount === 0) return;
    const cellText = (cell: TableCellLike | undefined) => sanitizePdfText(plainInline(cell?.tokens, cell?.text ?? '')).trim();
    const headerTexts = Array.from({ length: columnCount }, (_, column) => cellText(headerCells[column]));
    const bodyTexts = bodyRows.map((row) => Array.from({ length: columnCount }, (_, column) => cellText(row[column])));
    const hasHeader = headerTexts.some((text) => text.length > 0);
    const tableSize = Math.max(8.2, style.bodySize - 0.6);
    const paddingX = 5;
    const paddingY = 4;
    const lineHeight = tableSize * 1.3;

    doc.setFont(style.font, 'normal');
    doc.setFontSize(tableSize);
    const weights = Array.from({ length: columnCount }, (_, column) => {
      const texts = [headerTexts[column], ...bodyTexts.map((row) => row[column])];
      const longestChars = Math.max(...texts.map((text) => text.length));
      const longestWord = Math.max(...texts.flatMap((text) => text.split(' ')).map((word) => doc.getTextWidth(word)));
      return Math.max(longestWord, longestChars * 2.35, 26);
    });
    const totalWeight = weights.reduce((sum, weight) => sum + weight, 0) || 1;
    const widths = weights.map((weight) => (contentWidth * weight) / totalWeight);
    const aligns = Array.from({ length: columnCount }, (_, column) => token.align?.[column] ?? 'left');

    const layoutRow = (cells: string[], bold: boolean) => {
      doc.setFont(style.font, bold ? 'bold' : 'normal');
      doc.setFontSize(tableSize);
      const lines = cells.map((text, column) => {
        if (!text) return [];
        return doc.splitTextToSize(text, Math.max(widths[column] - paddingX * 2, 12)) as string[];
      });
      const lineCount = Math.max(1, ...lines.map((cellLines) => cellLines.length));
      return { lines, height: lineCount * lineHeight + paddingY * 2 };
    };

    const paintRow = (layout: ReturnType<typeof layoutRow>, bold: boolean) => {
      if (bold) {
        doc.setFillColor(235, 241, 238);
        doc.rect(marginX, y, contentWidth, layout.height, 'F');
      }
      let x = marginX;
      for (let column = 0; column < columnCount; column++) {
        doc.setDrawColor(196, 204, 199);
        doc.setLineWidth(0.4);
        doc.rect(x, y, widths[column], layout.height, 'S');
        doc.setFont(style.font, bold ? 'bold' : 'normal');
        doc.setFontSize(tableSize);
        doc.setTextColor(...(bold ? style.accent : style.color));
        const cellLines = layout.lines[column];
        for (let line = 0; line < cellLines.length; line++) {
          const width = doc.getTextWidth(cellLines[line]);
          let textX = x + paddingX;
          if (aligns[column] === 'center') textX = x + (widths[column] - width) / 2;
          else if (aligns[column] === 'right') textX = x + widths[column] - paddingX - width;
          doc.text(cellLines[line], textX, y + paddingY + tableSize + line * lineHeight);
        }
        x += widths[column];
      }
      y += layout.height;
    };

    const headerLayout = hasHeader ? layoutRow(headerTexts, true) : undefined;
    if (headerLayout) {
      if (y + headerLayout.height > pageHeight - style.marginBottom) {
        doc.addPage();
        y = style.marginTop;
      }
      paintRow(headerLayout, true);
    }
    for (const row of bodyTexts) {
      const rowLayout = layoutRow(row, false);
      if (y + rowLayout.height > pageHeight - style.marginBottom) {
        doc.addPage();
        y = style.marginTop;
        if (headerLayout) paintRow(headerLayout, true);
      }
      paintRow(rowLayout, false);
    }
    y += style.bodySize * 0.5;
  }

  function renderTokens(tokens: unknown[], indent: number) {
    for (const raw of tokens) {
      const token = raw as {
        type?: string;
        depth?: number;
        text?: string;
        tokens?: InlineLike[];
        items?: unknown[];
        start?: number;
        ordered?: boolean;
        header?: Array<{ text?: string; tokens?: InlineLike[] }>;
        rows?: Array<Array<{ text?: string; tokens?: InlineLike[] }>>;
      };
      if (!token || typeof token !== 'object') continue;
      const type = token.type;
      if (type === 'heading') {
        const depth = token.depth ?? 1;
        const text = plainInline(token.tokens, token.text ?? '');
        renderHeading(depth, text, depth === 1 && y === style.marginTop && !renderedName);
        if (depth === 1 && y > style.marginTop) renderedName = true;
      } else if (type === 'paragraph' || type === 'text') {
        const inline = (token.tokens ?? [{ type: 'text', text: token.text ?? '' }]) as InlineLike[];
        writeInline(inline, indent, marginX + contentWidth - indent, style.bodySize);
        y += style.bodySize * 0.36;
      } else if (type === 'list') {
        renderList(token as unknown as Tokens.List, indent);
      } else if (type === 'code') {
        const size = Math.max(7.5, style.bodySize - 1);
        const lineHeight = size * style.lineGap;
        doc.setFont('courier', 'normal');
        doc.setFontSize(size);
        doc.setTextColor(70, 70, 70);
        const lines = doc.splitTextToSize(token.text ?? '', marginX + contentWidth - indent - 10) as string[];
        for (const line of lines) {
          const lineTop = startLine(lineHeight);
          doc.setFont('courier', 'normal');
          doc.setFontSize(size);
          doc.text(line, indent + 8, lineTop + size);
          y = lineTop + lineHeight;
        }
        y += size * 0.5;
      } else if (type === 'blockquote') {
        renderTokens((token.tokens ?? []) as unknown[], indent + 14);
      } else if (type === 'hr') {
        y += 4;
        const lineTop = startLine(8);
        doc.setDrawColor(...style.accent);
        doc.setLineWidth(0.6);
        doc.line(marginX, lineTop + 4, marginX + contentWidth, lineTop + 4);
        y = lineTop + 8;
      } else if (type === 'table') {
        renderTable(token as unknown as { header?: TableCellLike[]; rows?: TableCellLike[][]; align?: Array<string | null> });
      } else if (type === 'html') {
        const text = (token.text ?? '').replace(/<[^>]+>/g, '').trim();
        if (text) {
          writeInline([{ type: 'text', text }], indent, marginX + contentWidth - indent, style.bodySize);
          y += style.bodySize * 0.36;
        }
      } else if (token.tokens?.length) {
        const inline = token.tokens as InlineLike[];
        writeInline(inline, indent, marginX + contentWidth - indent, style.bodySize);
        y += style.bodySize * 0.36;
      }
    }
  }

  let renderedName = false;
  const tokens = marked.lexer(source);
  renderTokens(tokens as unknown[], marginX);

  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    doc.setFont(style.font, 'normal');
    doc.setFontSize(8);
    doc.setTextColor(130, 130, 130);
    const label = `${page} / ${pages}`;
    const width = doc.getTextWidth(label);
    doc.text(label, pageWidth - marginX - width, pageHeight - 14);
  }

  const buffer = doc.output('arraybuffer');
  return new Blob([new Uint8Array(buffer)], { type: 'application/pdf' });
}
