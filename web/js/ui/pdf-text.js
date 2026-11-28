// =====================================================================
//  pdf-text.js - reads the text of an assignment PDF (lecturer's browser)
// =====================================================================
// The lecturer uploads the assignment as a PDF. Students open the PDF itself;
// the AI check needs its TEXT. The text is read once, here, with pdf.js
// (Mozilla, Apache-2.0, in vendor/pdfjs) and saved with the assignment, so
// no PDF is sent to the AI on every check. pdf.js is loaded only when a PDF
// is chosen (it is large), never on the students' pages.

const LIB = '../../vendor/pdfjs/pdf.min.js';
const WORKER = '../../vendor/pdfjs/pdf.worker.min.js';

let lib = null;

/**
 * Reads all the text of a PDF, page by page.
 * @param {ArrayBuffer} data - the PDF file
 * @param {number} maxChars - stop after this many characters
 * @returns {Promise<{text:string, pages:number}>} the text ('' for a scanned PDF) and the page count
 * @throws {Error} when the file is not a readable PDF
 */
export async function pdfText(data, maxChars)
{
    if (lib === null)
    {
        lib = await import(LIB);
        lib.GlobalWorkerOptions.workerSrc = new URL(WORKER, import.meta.url).href;
    }
    // pdf.js takes the buffer over, so it gets a copy and the caller keeps the original
    const doc = await lib.getDocument({ data: new Uint8Array(data.slice(0)) }).promise;
    let text = '';
    try
    {
        for (let i = 1; i <= doc.numPages && text.length < maxChars; i++)
        {
            const page = await doc.getPage(i);
            const content = await page.getTextContent();
            let line = '';
            for (const item of content.items)
            {
                line += item.str;
                if (item.hasEOL)
                {
                    text += line.trimEnd() + '\n';
                    line = '';
                }
            }
            text += line.trimEnd() + '\n\n';
        }
        return { text: text.replace(/\n{3,}/g, '\n\n').trim().slice(0, maxChars), pages: doc.numPages };
    }
    finally
    {
        await doc.destroy();
    }
}
