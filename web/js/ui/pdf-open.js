// =====================================================================
//  pdf-open.js - shows an assignment's PDF (lecturer and student pages)
// =====================================================================
// The PDF is kept in the data layer as text (base64). To show it, the page
// turns it back into a file in the browser's memory and opens it in a new
// tab; when the browser blocks new tabs, the file is downloaded instead.

import { base64ToBytes } from '../core/assignments.js';

/** How long the in-memory file stays available to the opened tab. */
const KEEP_MS = 5 * 60 * 1000;

/**
 * Opens the PDF of an assignment.
 * @param {object} store - data layer
 * @param {{id:string, title:string, pdf:?{name:string}}} a - assignment
 * @returns {Promise<void>}
 * @throws {Error} 'no-pdf' when the assignment has no file
 */
export async function openPdf(store, a)
{
    // opened now, inside the click, so the browser does not treat it as a pop-up
    const tab = window.open('', '_blank');
    try
    {
        const base64 = await store.assignmentPdf(a.id);
        if (!base64)
        {
            throw new Error('no-pdf');
        }
        const url = URL.createObjectURL(new Blob([base64ToBytes(base64)], { type: 'application/pdf' }));
        if (tab)
        {
            tab.location.href = url;
        }
        else
        {
            const link = document.createElement('a');
            link.href = url;
            link.download = (a.pdf && a.pdf.name) || (a.title + '.pdf');
            document.body.appendChild(link);
            link.click();
            link.remove();
        }
        setTimeout(() => URL.revokeObjectURL(url), KEEP_MS);
    }
    catch (e)
    {
        if (tab)
        {
            tab.close();
        }
        throw e;
    }
}
