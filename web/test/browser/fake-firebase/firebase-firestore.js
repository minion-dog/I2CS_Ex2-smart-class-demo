// A stand-in for Google's firebase-firestore.js in the real-mode browser suite (real-mode.cjs).
// Every call goes to the test (window.__firestore, given with exposeBinding), where ONE pretend
// database (web/test/rules/pretend-firestore.mjs) is shared by every device of the test, so
// the lecturer's computer and the students' phones see the same class. A live query asks
// again every 150 ms and calls back when the answer changed.
// It is not Google's database: it checks only who may read the lessons (the line between
// "student" and "not on the class list"). Firebase's real rules are tested on Google's own
// emulator (web/test/rules/real-store.mjs).
const POLL_MS = 150;
const SIGNED_IN = 'fake-google-signed-in';

/** A time of the server, as Firestore gives it. */
export class Timestamp
{
    constructor(ms)
    {
        this.ms = ms;
    }

    toMillis()
    {
        return this.ms;
    }

    static fromMillis(ms)
    {
        return new Timestamp(ms);
    }
}

const SERVER_TIME = Object.freeze({ serverTime: true });
const DB = Object.freeze({ kind: 'db' });

/**
 * A value as it travels to the test (JSON, with times marked).
 * @param {any} v - a value of a document
 * @returns {any} JSON
 */
function encode(v)
{
    if (v === SERVER_TIME)
    {
        return { __ts: 'server' };
    }
    if (v instanceof Timestamp)
    {
        return { __ts: v.ms };
    }
    if (Array.isArray(v))
    {
        return v.map(encode);
    }
    if (v && typeof v === 'object')
    {
        const out = {};
        for (const [k, x] of Object.entries(v))
        {
            if (x !== undefined)
            {
                out[k] = encode(x);
            }
        }
        return out;
    }
    return v;
}

/**
 * A value as it comes back from the test.
 * @param {any} v - JSON
 * @returns {any} the value, times as Timestamp
 */
function decode(v)
{
    if (Array.isArray(v))
    {
        return v.map(decode);
    }
    if (v && typeof v === 'object')
    {
        if (Object.keys(v).length === 1 && typeof v.__ts === 'number')
        {
            return new Timestamp(v.__ts);
        }
        const out = {};
        for (const [k, x] of Object.entries(v))
        {
            out[k] = decode(x);
        }
        return out;
    }
    return v;
}

/**
 * Sends one request to the shared database, as the account signed in on this device.
 * @param {object} request - the request
 * @returns {Promise<object>} the answer
 */
async function call(request)
{
    let who = null;
    try
    {
        who = JSON.parse(localStorage.getItem(SIGNED_IN) || 'null');
    }
    catch (e)
    {
        who = null;
    }
    const answer = await window.__firestore(Object.assign({ who: who }, request));
    if (answer && answer.error)
    {
        const e = new Error('FirebaseError: ' + answer.error.message);
        e.code = answer.error.code;
        throw e;
    }
    return answer;
}

export function initializeFirestore()
{
    return DB;
}

export function getFirestore()
{
    return DB;
}

export function persistentLocalCache()
{
    return {};
}

export function persistentMultipleTabManager()
{
    return {};
}

export function serverTimestamp()
{
    return SERVER_TIME;
}

export function doc(parent, ...parts)
{
    if (parent && parent.kind === 'col')
    {
        const id = parts.length > 0 ? parts.join('/') : 'auto' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
        return { kind: 'doc', path: parent.path + '/' + id, id: id.split('/').pop() };
    }
    return { kind: 'doc', path: parts.join('/'), id: parts[parts.length - 1] };
}

export function collection(parent, ...parts)
{
    return { kind: 'col', path: parts.join('/') };
}

export function where(field, op, value)
{
    return { part: 'where', field: field, op: op, value: encode(value) };
}

export function orderBy(field, dir)
{
    return { part: 'order', field: field, dir: dir || 'asc' };
}

export function limit(n)
{
    return { part: 'limit', n: n };
}

export function query(base, ...parts)
{
    if (base.kind === 'query')
    {
        return { kind: 'query', col: base.col, parts: base.parts.concat(parts) };
    }
    return { kind: 'query', col: base.path, parts: parts };
}

/**
 * A document's snapshot, as the store reads it.
 * @param {string} path - the document
 * @param {{exists:boolean, data:?object}} found - from the test
 * @returns {object} snapshot
 */
function snapshot(path, found)
{
    const data = found.exists ? decode(found.data) : undefined;
    const id = path.split('/').pop();
    return { id: id, ref: { kind: 'doc', path: path, id: id }, exists: () => found.exists, data: () => data,
        metadata: { hasPendingWrites: false, fromCache: false } };
}

/**
 * A list's snapshot.
 * @param {{docs: {path:string, data:object}[]}} found - from the test
 * @returns {object} snapshot
 */
function listOf(found)
{
    const docs = found.docs.map((d) => snapshot(d.path, { exists: true, data: d.data }));
    return { docs: docs, size: docs.length, empty: docs.length === 0, forEach: (cb) => docs.forEach(cb) };
}

/**
 * The request that reads a document, a collection or a query.
 * @param {object} t - the target
 * @returns {object} request
 */
function reading(t)
{
    if (t.kind === 'doc')
    {
        return { op: 'get', path: t.path };
    }
    return t.kind === 'col' ? { op: 'list', col: t.path, parts: [] } : { op: 'list', col: t.col, parts: t.parts };
}

export async function getDoc(ref)
{
    return snapshot(ref.path, await call(reading(ref)));
}

export const getDocFromServer = getDoc;

export async function getDocs(q)
{
    return listOf(await call(reading(q)));
}

export async function setDoc(ref, data, options)
{
    await call({ op: 'batch', steps: [['set', ref.path, encode(data), Boolean(options && options.merge)]] });
}

export async function updateDoc(ref, data)
{
    await call({ op: 'batch', steps: [['update', ref.path, encode(data)]] });
}

export async function deleteDoc(ref)
{
    await call({ op: 'batch', steps: [['delete', ref.path]] });
}

export async function addDoc(col, data)
{
    const ref = doc(col);
    await setDoc(ref, data);
    return ref;
}

export function writeBatch()
{
    const steps = [];
    const batch = {
        set: (ref, data, options) =>
        {
            steps.push(['set', ref.path, encode(data), Boolean(options && options.merge)]);
            return batch;
        },
        update: (ref, data) =>
        {
            steps.push(['update', ref.path, encode(data)]);
            return batch;
        },
        delete: (ref) =>
        {
            steps.push(['delete', ref.path]);
            return batch;
        },
        commit: () => call({ op: 'batch', steps: steps })
    };
    return batch;
}

export function onSnapshot(target, a, b, c)
{
    const next = typeof a === 'function' ? a : b;
    const fail = typeof a === 'function' ? b : c;
    let last = null;
    let stopped = false;
    const tick = async () =>
    {
        if (stopped)
        {
            return;
        }
        try
        {
            const found = await call(reading(target));
            const key = JSON.stringify(found);
            if (key !== last && !stopped)
            {
                last = key;
                next(target.kind === 'doc' ? snapshot(target.path, found) : listOf(found));
            }
        }
        catch (e)
        {
            stopped = true;                      // as Firestore: a refused listener stops
            if (fail)
            {
                fail(e);
            }
            return;
        }
        setTimeout(tick, POLL_MS);
    };
    tick();
    return () =>
    {
        stopped = true;
    };
}
