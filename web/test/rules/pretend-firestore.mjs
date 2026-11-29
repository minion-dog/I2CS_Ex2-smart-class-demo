// =====================================================================
//  pretend-firestore.mjs - a Firestore that lives in memory, for tests
// =====================================================================
// The real store (web/js/data/firebase-store.js) calls Google's Firestore. Google's own
// test server (the "emulator") runs on GitHub on every push, but not on every computer.
// So that the real store's code still RUNS on our computers on every commit, this file
// answers the same calls from a Map in memory.
//
// What it is: the functions the real store uses (doc, getDoc, setDoc, writeBatch, query,
// onSnapshot...), with Firestore's own limits that have bitten real projects: a field
// with no value is refused unless the store asked to leave such fields out, a list inside
// a list is refused, a document over 1 MB is refused, update() needs an existing document.
// What it is NOT: it has NO security rules. Every "the server must refuse this" check
// needs Google's emulator (web/test/rules/real-store.mjs says which, and GitHub runs them).

const DOC_MAX_BYTES = 1048576;          // Firestore's limit for one document

/** The server's time inside a document. */
class Stamp
{
    /** @param {number} ms - time in ms */
    constructor(ms)
    {
        this.ms = ms;
    }

    /** @returns {number} ms */
    toMillis()
    {
        return this.ms;
    }
}

/**
 * Makes one pretend database with the functions of 'firebase/firestore'.
 * @param {{ignoreUndefined?:boolean}} [options] - ignoreUndefined: as initializeFirestore's ignoreUndefinedProperties
 * @returns {{f:object, db:object, dump:function():Map<string,object>}} the functions, the database handle, and its content
 */
export function pretendFirestore(options)
{
    const ignoreUndefined = !options || options.ignoreUndefined !== false;
    const data = new Map();             // 'sessions/abc' -> the document's fields
    const watchers = new Set();
    const db = { kind: 'db' };
    const NOW = { kind: 'server-time' };
    let nextId = 1;

    /**
     * An error with a Firestore code.
     * @param {string} code - e.g. 'not-found'
     * @param {string} text - details
     * @returns {Error} the error
     */
    function fail(code, text)
    {
        const e = new Error(code + ': ' + text);
        e.code = code;
        return e;
    }

    const isPlain = (v) => v !== null && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype;

    /**
     * Copies a value the way a write stores it.
     * @param {any} v - a value from the store
     * @param {string} where - the field, for an error
     * @returns {any} the stored copy
     */
    function stored(v, where)
    {
        if (v === NOW)
        {
            return new Stamp(Date.now());
        }
        if (v === undefined)
        {
            throw fail('invalid-argument', 'Unsupported field value: undefined (found in field ' + where + ')');
        }
        if (Array.isArray(v))
        {
            if (v.some(Array.isArray))
            {
                throw fail('invalid-argument', 'Nested arrays are not supported (found in field ' + where + ')');
            }
            return Array.from(v, (x) => stored(x, where));
        }
        if (isPlain(v))
        {
            const out = {};
            for (const [k, x] of Object.entries(v))
            {
                if (k === '')
                {
                    throw fail('invalid-argument', 'a field needs a name (in ' + where + ')');
                }
                if (x === undefined && ignoreUndefined)
                {
                    continue;
                }
                out[k] = stored(x, where + '.' + k);
            }
            return out;
        }
        if (v instanceof Stamp || v === null || ['string', 'number', 'boolean'].includes(typeof v))
        {
            return v;
        }
        throw fail('invalid-argument', 'Unsupported field value (in field ' + where + '): ' + Object.prototype.toString.call(v));
    }

    /**
     * A copy for a reader, so a page cannot change the database by changing what it read.
     * @param {any} v - a stored value
     * @returns {any} the copy
     */
    function copy(v)
    {
        if (Array.isArray(v))
        {
            return v.map(copy);
        }
        if (isPlain(v))
        {
            const out = {};
            for (const [k, x] of Object.entries(v))
            {
                out[k] = copy(x);
            }
            return out;
        }
        return v;
    }

    /**
     * Checks the size of a document before it is kept.
     * @param {string} path - the document
     * @param {object} fields - its fields
     */
    function fits(path, fields)
    {
        const size = Buffer.byteLength(JSON.stringify(fields, (k, v) => (v instanceof Stamp ? v.ms : v)), 'utf8') + path.length;
        if (size > DOC_MAX_BYTES)
        {
            throw fail('invalid-argument', 'Document ' + path + ' is ' + size + ' bytes; the maximum is ' + DOC_MAX_BYTES);
        }
    }

    const docRef = (path) => ({ kind: 'doc', path: path, id: path.split('/').pop() });
    const snapOf = (path) =>
    {
        const fields = data.get(path);
        return {
            id: path.split('/').pop(), ref: docRef(path),
            exists: () => fields !== undefined,
            data: () => (fields === undefined ? undefined : copy(fields)),
            metadata: { hasPendingWrites: false, fromCache: false }
        };
    };

    /**
     * The documents a collection or a query gives, in order.
     * @param {object} target - a collection or a query
     * @returns {object[]} document snapshots
     */
    function run(target)
    {
        const q = target.kind === 'query' ? target : { col: target.path, filters: [], order: null, max: 0 };
        const depth = q.col.split('/').length + 1;
        let rows = [...data.keys()].filter((p) => p.startsWith(q.col + '/') && p.split('/').length === depth).sort();
        for (const [field, value] of q.filters)
        {
            rows = rows.filter((p) => data.get(p)[field] === value);
        }
        if (q.order !== null)
        {
            const [field, dir] = q.order;
            const key = (p) =>
            {
                const v = data.get(p)[field];
                return v instanceof Stamp ? v.ms : v;
            };
            rows = rows.filter((p) => data.get(p)[field] !== undefined);        // as Firestore: no field, not in the result
            rows.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0) * (dir === 'desc' ? -1 : 1));
        }
        if (q.max > 0)
        {
            rows = rows.slice(0, q.max);
        }
        return rows.map(snapOf);
    }

    const listOf = (target) =>
    {
        const docs = run(target);
        return { docs: docs, size: docs.length, empty: docs.length === 0, forEach: (cb) => docs.forEach(cb) };
    };

    /** Tells every watcher what it watches now (after a change). */
    function tell()
    {
        for (const w of [...watchers])
        {
            queueMicrotask(() =>
            {
                if (watchers.has(w))
                {
                    w.next(w.target.kind === 'doc' ? snapOf(w.target.path) : listOf(w.target));
                }
            });
        }
    }

    /**
     * One write, checked but not yet kept: returns the function that keeps it.
     * @param {string} kind - 'set' | 'update' | 'delete'
     * @param {object} ref - document
     * @param {object} [fields] - what to write
     * @param {object} [opts] - {merge}
     * @returns {function():void} applies the write
     */
    function prepare(kind, ref, fields, opts)
    {
        if (!ref || ref.kind !== 'doc')
        {
            throw fail('invalid-argument', 'a write needs a document');
        }
        if (kind === 'delete')
        {
            return () => data.delete(ref.path);
        }
        const clean = stored(fields, ref.path);
        if (kind === 'update')
        {
            if (!data.has(ref.path))
            {
                throw fail('not-found', 'No document to update: ' + ref.path);
            }
            for (const k of Object.keys(clean))
            {
                if (k.includes('.'))
                {
                    throw fail('unimplemented', 'the pretend Firestore has no "a.b" field paths (update of ' + ref.path + ')');
                }
            }
        }
        const merged = kind === 'update' || (opts && opts.merge) ? Object.assign({}, data.get(ref.path) || {}, clean) : clean;
        fits(ref.path, merged);
        return () => data.set(ref.path, merged);
    }

    const f = {
        Timestamp: { fromMillis: (ms) => new Stamp(ms) },
        serverTimestamp: () => NOW,
        doc: (parent, ...parts) =>
        {
            if (parent && parent.kind === 'col')
            {
                return docRef(parent.path + '/' + (parts.length > 0 ? parts.join('/') : 'auto' + String(nextId++).padStart(6, '0')));
            }
            const path = parts.join('/');
            if (parts.length === 0 || path.split('/').length % 2 !== 0 || path.split('/').some((p) => p === ''))
            {
                throw fail('invalid-argument', 'not a document path: "' + path + '"');
            }
            return docRef(path);
        },
        collection: (parent, ...parts) =>
        {
            const path = parts.join('/');
            if (path.split('/').length % 2 !== 1 || path.split('/').some((p) => p === ''))
            {
                throw fail('invalid-argument', 'not a collection path: "' + path + '"');
            }
            return { kind: 'col', path: path };
        },
        where: (field, op, value) =>
        {
            if (op !== '==')
            {
                throw fail('unimplemented', 'the pretend Firestore only knows where(field, "==", value)');
            }
            return { part: 'where', field: field, value: value };
        },
        orderBy: (field, dir) => ({ part: 'order', field: field, dir: dir || 'asc' }),
        limit: (n) => ({ part: 'limit', n: n }),
        query: (base, ...parts) =>
        {
            const q = base.kind === 'query' ? { kind: 'query', col: base.col, filters: base.filters.slice(), order: base.order, max: base.max }
                : { kind: 'query', col: base.path, filters: [], order: null, max: 0 };
            for (const p of parts)
            {
                if (p.part === 'where')
                {
                    q.filters.push([p.field, p.value]);
                }
                else if (p.part === 'order')
                {
                    q.order = [p.field, p.dir];
                }
                else
                {
                    q.max = p.n;
                }
            }
            return q;
        },
        getDoc: async (ref) => snapOf(ref.path),
        getDocFromServer: async (ref) => snapOf(ref.path),
        getDocs: async (target) => listOf(target),
        setDoc: async (ref, fields, opts) =>
        {
            prepare('set', ref, fields, opts)();
            tell();
        },
        updateDoc: async (ref, fields) =>
        {
            prepare('update', ref, fields)();
            tell();
        },
        deleteDoc: async (ref) =>
        {
            prepare('delete', ref)();
            tell();
        },
        addDoc: async (col, fields) =>
        {
            const ref = f.doc(col);
            prepare('set', ref, fields)();
            tell();
            return ref;
        },
        writeBatch: () =>
        {
            const steps = [];
            const batch = {
                set: (ref, fields, opts) => (steps.push(['set', ref, fields, opts]), batch),
                update: (ref, fields) => (steps.push(['update', ref, fields]), batch),
                delete: (ref) => (steps.push(['delete', ref]), batch),
                commit: async () =>
                {
                    // all or nothing: every step is checked on a copy before one is kept
                    const before = new Map(data);
                    try
                    {
                        for (const s of steps)
                        {
                            prepare(...s)();
                        }
                    }
                    catch (e)
                    {
                        data.clear();
                        before.forEach((v, k) => data.set(k, v));
                        throw e;
                    }
                    tell();
                }
            };
            return batch;
        },
        onSnapshot: (target, a, b, c) =>
        {
            const next = typeof a === 'function' ? a : b;
            const w = { target: target, next: next, error: typeof a === 'function' ? b : c };
            watchers.add(w);
            queueMicrotask(() =>
            {
                if (watchers.has(w))
                {
                    w.next(target.kind === 'doc' ? snapOf(target.path) : listOf(target));
                }
            });
            return () => watchers.delete(w);
        }
    };
    return { f: f, db: db, dump: () => new Map([...data].map(([k, v]) => [k, copy(v)])) };
}
