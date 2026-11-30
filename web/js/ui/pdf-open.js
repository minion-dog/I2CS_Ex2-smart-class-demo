// =====================================================================
//  pdf-open.js - shows an assignment's PDF (lecturer and student pages)
// =====================================================================
// The PDF is kept in the data layer as text (base64). To show it, the page
// turns it back into a file in the browser's memory and opens it in a new
// tab; when the browser blocks new tabs, the file is downloaded instead.

import { base64ToBytes } from '../core/assignments.js';
import { opensInTab } from '../core/assignment-updates.js';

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

/**
 * Opens the PDF a student submitted (the lecturer, or the student himself).
 * @param {object} store - data layer
 * @param {string} aid - assignment
 * @param {string} email - the student
 * @param {string} name - the file's name (for a download when new tabs are blocked)
 * @returns {Promise<void>}
 * @throws {Error} 'no-pdf' when the submission has no PDF
 */
export async function openSubmissionPdf(store, aid, email, name)
{
    const tab = window.open('', '_blank');           // inside the click, so it is not a blocked pop-up
    try
    {
        const base64 = await store.submissionPdf(aid, email);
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
            link.download = name || 'submission.pdf';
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

/**
 * Opens a file the lecturer added to an assignment (decision 87): a PDF, a picture or plain text
 * in a new tab, anything else (a .zip, data, code) is downloaded with its own name.
 * @param {object} store - data layer
 * @param {string} aid - assignment
 * @param {{id:string, name:string, type:string}} file - the file
 * @returns {Promise<void>}
 * @throws {Error} 'no-file' when it is not there
 */
export async function openAssignmentFile(store, aid, file)
{
    const inTab = opensInTab(file);
    const tab = inTab ? window.open('', '_blank') : null;      // inside the click, so it is not a blocked pop-up
    try
    {
        const base64 = await store.assignmentFile(aid, file.id);
        if (!base64)
        {
            throw new Error('no-file');
        }
        const type = /\.pdf$/i.test(file.name) ? 'application/pdf' : (file.type || 'application/octet-stream');
        const url = URL.createObjectURL(new Blob([base64ToBytes(base64)], { type: type }));
        if (tab)
        {
            tab.location.href = url;
        }
        else
        {
            const link = document.createElement('a');
            link.href = url;
            link.download = file.name;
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
