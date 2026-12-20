import { expect, it } from 'vitest';
import { CV_PDF_STYLES, createCvPdf, cvDocumentTitle, cvFileSlug, sanitizePdfText } from '../../frontend/src/cv-pdf.js';

const markdown = `# Jane Doe

Frontend developer with **React** and *TypeScript* experience.

## Experience

- Built accessible design systems
- Improved Core Web Vitals by 30%

### Skills

- React, TypeScript, CSS

## Education

| School | Year |
| --- | --- |
| University | 2020 |
`;

it('builds a valid PDF for every style without calling a model', async () => {
  const sizes = new Set<number>();
  for (const style of CV_PDF_STYLES) {
    const blob = createCvPdf(markdown, style.id, 'Jane Doe');
    expect(blob.type).toBe('application/pdf');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
    expect(bytes.length).toBeGreaterThan(1000);
    sizes.add(bytes.length);
  }
  expect(sizes.size).toBeGreaterThan(1);
});

it('rejects empty markdown and slugifies PDF filenames', () => {
  expect(() => createCvPdf('   ', 'classic')).toThrow(/CV content/);
  expect(cvFileSlug('Senior Frontend Developer')).toBe('senior-frontend-developer');
  expect(cvFileSlug('***')).toBe('cv');
});

it('normalizes non-breaking punctuation and strips emoji before PDF layout', () => {
  const source = '\u{1f4e7} vit@example.com | May 2023\u202f\u2013\u202fPresent | enterprise\u2011grade';
  expect(sanitizePdfText(source).trim()).toBe('vit@example.com | May 2023 - Present | enterprise-grade');
});

it('derives a PDF title from the first Markdown heading', () => {
  expect(cvDocumentTitle('# Vitalii Napastiuk  \nSenior Frontend Engineer')).toBe('Vitalii Napastiuk');
  expect(cvDocumentTitle('no heading', 'CV')).toBe('CV');
});

it('renders a Markdown table and contact lines into a PDF', async () => {
  const content = '# Vitalii Napastiuk\n\n\u{1f4e7} vit@example.com\n\n| Front-end | Testing |\n| --- | --- |\n| Angular, React | Playwright |\n';
  const blob = createCvPdf(content, 'modern', 'Vitalii Napastiuk');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
  expect(bytes.length).toBeGreaterThan(1000);
});
