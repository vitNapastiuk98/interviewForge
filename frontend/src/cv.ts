import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_TEXT_CHARS = 30_000;

async function extractPdf(file: File): Promise<{ name: string; text: string }> {
  const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist');
  GlobalWorkerOptions.workerSrc = workerUrl;
  const loading = getDocument({ data: new Uint8Array(await file.arrayBuffer()), useSystemFonts: false, useWasm: false, stopAtErrors: true });
  try {
    const pdf = await loading.promise;
    if (pdf.numPages > 100) throw new Error('Choose a PDF with at most 100 pages.');
    let text = '';
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const content = await page.getTextContent();
      text += content.items.map((item) => 'str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : '').join('') + '\n';
      page.cleanup();
      if (text.trim().length > MAX_TEXT_CHARS) throw new Error('Document text exceeds 30,000 characters. Choose a shorter PDF.');
    }
    if (!text.trim()) throw new Error('No text found. Export a text-based PDF; scans are not supported.');
    return { name: file.name.slice(0, 255), text: text.trim() };
  } catch (error) {
    if (error instanceof Error && error.name === 'PasswordException') throw new Error('Choose a PDF without password protection.');
    if (error instanceof Error && ['InvalidPDFException', 'UnknownErrorException'].includes(error.name)) throw new Error('The PDF could not be read. Export a new PDF and try again.');
    throw error;
  } finally { await loading.destroy(); }
}

export async function extractCv(file: File): Promise<{ name: string; text: string }> {
  if (!file.name.toLowerCase().endsWith('.pdf')) throw new Error('Choose a PDF file.');
  if (file.size > MAX_FILE_BYTES) throw new Error('Choose a PDF smaller than 10 MiB.');
  return extractPdf(file);
}

export async function extractDocument(file: File): Promise<{ name: string; text: string }> {
  if (file.size > MAX_FILE_BYTES) throw new Error('Choose a file smaller than 10 MiB.');
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.pdf')) return extractPdf(file);
  if (lower.endsWith('.txt') || lower.endsWith('.md') || lower.endsWith('.markdown') || lower.endsWith('.json')) {
    const text = (await file.text()).trim();
    if (!text) throw new Error('No text found in file.');
    if (text.length > MAX_TEXT_CHARS) throw new Error('Document text exceeds 30,000 characters. Choose a shorter file.');
    return { name: file.name.slice(0, 255), text };
  }
  throw new Error('Choose a PDF, TXT, or Markdown file.');
}
