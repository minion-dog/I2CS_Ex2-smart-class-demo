// =====================================================================
//  github.js - read a PUBLIC repository for the student's AI check
// =====================================================================
// Uses the public GitHub REST API with no key: 60 requests per hour per
// network address. A whole class on one campus Wi-Fi shares that number,
// so a check costs ONE request: the whole file tree at HEAD (the default
// branch). The files themselves come from raw.githubusercontent.com, which
// is not counted. Private repositories are not readable; the student can
// attach files instead.

import { githubParts, pickRepoFiles } from './prompts.js';

const API = 'https://api.github.com/repos/';
const RAW = 'https://raw.githubusercontent.com/';

/**
 * Downloads the chosen files of a repository.
 * @param {string} url - repository URL
 * @returns {Promise<{name:string, text:string}[]>} files (the ones that could be read)
 * @throws {Error} 'not-github' for other URLs, or 'GitHub <status>' (404 = no such public repository,
 *         403 / 429 = too many requests from this network for now)
 */
export async function fetchRepoFiles(url)
{
    const parts = githubParts(url);
    if (parts === null)
    {
        throw new Error('not-github');
    }
    const repo = parts.owner + '/' + parts.repo;
    const res = await fetch(API + repo + '/git/trees/HEAD?recursive=1', { headers: { Accept: 'application/vnd.github+json' } });
    if (!res.ok)
    {
        throw new Error('GitHub ' + res.status);
    }
    const tree = await res.json();
    const paths = pickRepoFiles(tree.tree || []);
    const files = await Promise.all(paths.map(async (p) =>
    {
        const raw = await fetch(RAW + repo + '/HEAD/' + p.split('/').map(encodeURIComponent).join('/')).catch(() => null);
        return raw && raw.ok ? { name: p, text: await raw.text() } : null;
    }));
    return files.filter((f) => f !== null);
}
