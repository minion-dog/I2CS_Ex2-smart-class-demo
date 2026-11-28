// =====================================================================
//  blob-db.js - a tiny key/value store for big texts (IndexedDB)
// =====================================================================
// WHY: in demo mode everything lives in localStorage, which holds only a few
// megabytes. An assignment PDF can be bigger than that, so the demo keeps
// PDFs here. IndexedDB is shared by all tabs of the site, like localStorage.
// When IndexedDB is not available (some private windows) the values stay in
// memory: the demo still works in that tab.

const DB_NAME = 'smartclass-demo-files';
const TABLE = 'files';
const memory = new Map();

/**
 * Opens the database.
 * @returns {Promise<IDBDatabase|null>} the database, or null when IndexedDB cannot be used
 */
function open()
{
    return new Promise((resolve) =>
    {
        try
        {
            const req = indexedDB.open(DB_NAME, 1);
            req.onupgradeneeded = () => req.result.createObjectStore(TABLE);
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => resolve(null);
        }
        catch (e)
        {
            resolve(null);
        }
    });
}

/**
 * Runs one request on the table.
 * @param {string} mode - 'readonly' or 'readwrite'
 * @param {function(IDBObjectStore):IDBRequest} work - makes the request
 * @returns {Promise<any>} the request's result, or undefined when IndexedDB cannot be used
 */
async function run(mode, work)
{
    const db = await open();
    if (db === null)
    {
        return undefined;
    }
    return new Promise((resolve) =>
    {
        const tx = db.transaction(TABLE, mode);
        const req = work(tx.objectStore(TABLE));
        tx.oncomplete = () =>
        {
            db.close();
            resolve(req.result);
        };
        tx.onerror = tx.onabort = () =>
        {
            db.close();
            resolve(undefined);
        };
    });
}

/**
 * Saves a text under a key.
 * @param {string} key - name
 * @param {string} value - text
 */
export async function putText(key, value)
{
    memory.set(key, value);
    await run('readwrite', (t) => t.put(value, key));
}

/**
 * Reads a text.
 * @param {string} key - name
 * @returns {Promise<string|null>} the text, or null
 */
export async function getText(key)
{
    const v = await run('readonly', (t) => t.get(key));
    if (typeof v === 'string')
    {
        return v;
    }
    return memory.has(key) ? memory.get(key) : null;
}

/** Removes everything (demo reset). */
export async function clearTexts()
{
    memory.clear();
    await run('readwrite', (t) => t.clear());
}
