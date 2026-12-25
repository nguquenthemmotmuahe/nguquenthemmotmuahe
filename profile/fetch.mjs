import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const config = JSON.parse(await readFile(resolve(root, 'profile/config.json'), 'utf8'));
const token = process.env.GITHUB_TOKEN;
if (!token) {
  console.log('GITHUB_TOKEN is not set. Keeping any existing public-data cache; sample cards will be used if there is none.');
  process.exit(0);
}

async function query(query, variables) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', 'User-Agent': 'profile-card-renderer' },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(45000)
  });
  if (!res.ok) throw new Error('GraphQL HTTP ' + res.status);
  const json = await res.json();
  if (json.errors?.length) throw new Error(json.errors.map(e => e.message).join('; '));
  return json.data;
}

const to = new Date();
const from = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate()) - 364 * 86400000);
const login = config.username;
const summary = await query(`
  query Profile($login: String!, $from: DateTime!, $to: DateTime!) {
    user(login: $login) {
      login avatarUrl(size: 400) followers { totalCount }
      contributionsCollection(from: $from, to: $to) {
        totalCommitContributions totalPullRequestContributions totalIssueContributions
        contributionCalendar {
          totalContributions
          weeks { contributionDays { date contributionCount weekday } }
        }
      }
    }
  }`, { login, from: from.toISOString(), to: to.toISOString() });
const user = summary.user;
if (!user) throw new Error('GitHub profile not found: ' + login);
const contributions = user.contributionsCollection;

let repos = 0, stars = 0, after = null;
const languages = new Map();
function addLanguages(connection) {
  for (const edge of connection.edges) {
    const item = languages.get(edge.node.name) || { name: edge.node.name, bytes: 0, color: edge.node.color };
    item.bytes += edge.size;
    languages.set(item.name, item);
  }
}
do {
  const result = await query(`
    query Repositories($login: String!, $after: String) {
      user(login: $login) {
        repositories(first: 100, after: $after, privacy: PUBLIC, ownerAffiliations: OWNER, orderBy: {field: NAME, direction: ASC}) {
          totalCount pageInfo { hasNextPage endCursor }
          nodes {
            id isFork stargazerCount
            languages(first: 100) {
              pageInfo { hasNextPage endCursor }
              edges { size node { name color } }
            }
          }
        }
      }
    }`, { login, after });
  const page = result.user.repositories;
  repos = page.totalCount;
  for (const repo of page.nodes) {
    stars += repo.stargazerCount;
    if (repo.isFork) continue;
    addLanguages(repo.languages);
    let next = repo.languages.pageInfo.hasNextPage ? repo.languages.pageInfo.endCursor : null;
    while (next) {
      const data = await query(`
        query Languages($id: ID!, $after: String) {
          node(id: $id) { ... on Repository {
            languages(first: 100, after: $after) { pageInfo { hasNextPage endCursor } edges { size node { name color } } }
          } }
        }`, { id: repo.id, after: next });
      const langPage = data.node.languages;
      addLanguages(langPage);
      next = langPage.pageInfo.hasNextPage ? langPage.pageInfo.endCursor : null;
    }
  }
  after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
} while (after);

const days = contributions.contributionCalendar.weeks.flatMap(w => w.contributionDays)
  .filter(d => d.date >= from.toISOString().slice(0, 10) && d.date <= to.toISOString().slice(0, 10))
  .sort((a, b) => a.date.localeCompare(b.date));
const data = {
  schema: 1, login, sample: false, period: { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) },
  stats: { commits: contributions.totalCommitContributions, prs: contributions.totalPullRequestContributions,
    issues: contributions.totalIssueContributions, stars, repos, followers: user.followers.totalCount },
  totalContributions: days.reduce((sum, day) => sum + day.contributionCount, 0),
  days, languages: [...languages.values()].sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name))
};
const dir = resolve(root, 'profile/data');
await mkdir(dir, { recursive: true });
if (config.avatar.source === 'github') {
  try {
    const url = new URL(user.avatarUrl);
    if (url.protocol !== 'https:' || url.hostname !== 'avatars.githubusercontent.com') throw new Error('Unexpected avatar host');
    const res = await fetch(url, { signal: AbortSignal.timeout(30000), redirect: 'error' });
    if (!res.ok || !res.headers.get('content-type')?.startsWith('image/')) throw new Error('Invalid avatar response');
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length > 5_000_000) throw new Error('Avatar exceeds 5 MB');
    await writeFile(resolve(dir, 'avatar.download'), bytes);
    await rename(resolve(dir, 'avatar.download'), resolve(dir, 'avatar.jpg'));
  } catch (error) {
    console.warn('Avatar refresh failed; keeping the cached or committed avatar:', error.message);
  }
}
await writeFile(resolve(dir, 'github.tmp'), JSON.stringify(data, null, 2) + '\n');
await rename(resolve(dir, 'github.tmp'), resolve(dir, 'github.json'));
console.log('Fetched', days.length, 'calendar days,', repos, 'public owned repositories, and', languages.size, 'languages.');
