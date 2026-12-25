#!/usr/bin/env node
// AI usage journal: stores entries, counts repeated jobs, remembers decisions.
// No dependencies. Run without arguments for usage.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';

const USAGE = `usage:
  journal.mjs new <journal.json>
  journal.mjs add <journal.json> <entries.json> [--through <ISO time>]
  journal.mjs decide <journal.json> <pattern> <accepted|automated|snoozed|rejected|none> [--note <text>] [--link <url or path>]
  journal.mjs stats <journal.json>
  journal.mjs scan-local [--since <ISO time>]`;

const SUGGEST_AT = 3; // repeats before a job is worth proposing
const RESURFACE_AFTER = 3; // further repeats before a snoozed job comes back
const STATUSES = ['accepted', 'automated', 'snoozed', 'rejected'];
const LIMITS = { id: 100, title: 120, project: 60, category: 30, pattern: 50, task: 200, friction: 200 };
const REQUIRED = ['id', 'date', 'title', 'category', 'pattern', 'task'];
const PRIVATE = [
  [/\b(sk-[\w-]{16,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|xox[abprs]-[\w-]{10,}|AKIA[0-9A-Z]{16}|eyJ[\w-]{10,}\.[\w-]{10,})/, 'an access token'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY/, 'a private key'],
  [/(password|passwd|hasło|haslo)\s*[:=]\s*\S+/i, 'a password'],
  [/[\w.+-]+@[\w-]+\.[\w.-]+/, 'an e-mail address'],
];

function fail(message) {
  console.error(message);
  process.exit(1);
}

function load(path) {
  if (!existsSync(path)) fail(`${path} does not exist. Start one with: journal.mjs new ${path}`);
  const journal = JSON.parse(readFileSync(path, 'utf8'));
  if (journal.version !== 1 || !Array.isArray(journal.entries)) fail(`${path} is not a version 1 journal`);
  return journal;
}

// One record per line keeps versions of the file easy to compare.
function save(path, journal) {
  const lines = (list) => (list.length ? `[\n${list.map((x) => `  ${JSON.stringify(x)}`).join(',\n')}\n]` : '[]');
  journal.entries.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
  writeFileSync(
    path,
    `{"version": 1, "scannedThrough": ${JSON.stringify(journal.scannedThrough)},\n` +
      `"patterns": ${lines(summarise(journal))},\n` +
      `"decisions": ${JSON.stringify(journal.decisions)},\n` +
      `"entries": ${lines(journal.entries)}}\n`,
  );
}

const tidy = (s) => s.trim().replace(/\s+/g, ' ');

// "audyt seo" and "Audyt SEO" are the same job: keep the spelling that came first.
function spelling(known, name) {
  const wanted = tidy(name).toLowerCase();
  return known.find((k) => k.toLowerCase() === wanted) ?? tidy(name);
}

function isoTime(value, name) {
  const time = new Date(value);
  if (Number.isNaN(time.getTime())) fail(`${name}: "${value}" is not a date`);
  return time.toISOString();
}

function checkEntry(raw, index) {
  const problems = [];
  const entry = { source: raw.source ?? 'cloud' };
  for (const key of Object.keys(LIMITS)) {
    if (raw[key] === undefined || raw[key] === '') {
      if (REQUIRED.includes(key)) problems.push(`${key} is missing`);
      continue;
    }
    const value = tidy(String(raw[key]));
    if (value.length > LIMITS[key]) problems.push(`${key} is longer than ${LIMITS[key]} characters`);
    for (const [regex, what] of PRIVATE) if (regex.test(value)) problems.push(`${key} contains ${what}`);
    entry[key] = value;
  }
  if (!raw.date) problems.push('date is missing');
  else if (!/^\d{4}-\d{2}-\d{2}/.test(raw.date)) problems.push('date must start with YYYY-MM-DD');
  else entry.date = raw.date.slice(0, 10);
  return problems.length ? { problems: `entry ${index + 1} (${raw.id ?? 'no id'}): ${problems.join('; ')}` } : { entry };
}

function summarise({ entries, decisions }) {
  const groups = new Map();
  for (const entry of entries) groups.set(entry.pattern, [...(groups.get(entry.pattern) ?? []), entry]);
  for (const name of Object.keys(decisions)) if (!groups.has(name)) groups.set(name, []);

  return [...groups]
    .map(([name, list]) => {
      const dates = list.map((e) => e.date).sort();
      const decision = decisions[name];
      const since = decision ? list.length - decision.count : list.length;
      let state = decision?.status ?? (list.length >= SUGGEST_AT ? 'candidate' : 'watching');
      if (state === 'snoozed' && since >= RESURFACE_AFTER) state = 'candidate';
      return {
        pattern: name,
        state,
        count: list.length,
        days: new Set(dates).size,
        first: dates[0],
        last: dates.at(-1),
        category: list[0]?.category,
        projects: [...new Set(list.map((e) => e.project).filter(Boolean))],
        ...(decision && { sinceDecision: since, note: decision.note, link: decision.link }),
      };
    })
    .sort((a, b) => b.count - a.count || a.pattern.localeCompare(b.pattern));
}

function printStats(journal) {
  const patterns = summarise(journal);
  const tally = (key) => {
    const counts = {};
    for (const e of journal.entries) if (e[key]) counts[e[key]] = (counts[e[key]] ?? 0) + 1;
    return Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ') || 'none';
  };
  console.log(`entries: ${journal.entries.length}\nscanned through: ${journal.scannedThrough ?? 'never'}`);
  console.log(`categories: ${tally('category')}\nprojects: ${tally('project')}`);

  const headings = {
    candidate: 'CANDIDATES (propose these)',
    accepted: 'ACCEPTED, NOT BUILT YET',
    automated: 'AUTOMATED (check whether repeats since the decision used the automation)',
    snoozed: 'SNOOZED',
    rejected: 'REJECTED (do not propose again)',
    watching: 'WATCHING (too few repeats)',
  };
  for (const [state, heading] of Object.entries(headings)) {
    const group = patterns.filter((p) => p.state === state);
    if (!group.length) continue;
    console.log(`\n${heading}`);
    for (const p of group) {
      const span = p.count ? `${p.count}x on ${p.days} day(s), ${p.first} to ${p.last}` : 'no entries';
      const after = p.sinceDecision === undefined ? '' : `, ${p.sinceDecision} since the decision`;
      console.log(`- ${p.pattern} [${p.category ?? '-'}]: ${span}${after}${p.projects.length ? `; ${p.projects.join(', ')}` : ''}${p.note ? `; note: ${p.note}` : ''}${p.link ? `; ${p.link}` : ''}`);
      if (state === 'candidate')
        for (const e of journal.entries.filter((x) => x.pattern === p.pattern))
          console.log(`    ${e.date} ${e.title}: ${e.task}${e.friction ? ` (friction: ${e.friction})` : ''}`);
    }
  }
}

// Reads the transcripts Claude Code keeps on this machine and prints one JSON line per session.
function scanLocal(since) {
  if (process.env.CLAUDE_CODE_REMOTE === 'true')
    fail('This is a cloud session: its only local transcript is this conversation. Use the session list instead.');
  const root = join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude'), 'projects');
  if (!existsSync(root)) fail(`No transcripts: ${root} does not exist`);
  const files = readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .flatMap((d) => readdirSync(join(root, d.name)).filter((f) => f.endsWith('.jsonl')).map((f) => join(root, d.name, f)))
    .filter((f) => !since || statSync(f).mtime.toISOString() > since);

  for (const file of files) {
    const session = { id: basename(file, '.jsonl'), source: 'local', prompts: [] };
    let turns = 0;
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      let record;
      try {
        record = JSON.parse(line);
      } catch {
        continue; // blank line, or the last line of a session still being written
      }
      if (record.type === 'ai-title') session.title = record.aiTitle;
      if (record.type !== 'user' || record.isMeta || record.isSidechain) continue;
      if (record.origin && record.origin.kind !== 'human') continue;
      const content = record.message?.content;
      const text = (typeof content === 'string' ? content : (content ?? []).filter((b) => b.type === 'text').map((b) => b.text).join(' '))
        .replace(/<(system-reminder|local-command-[a-z]+|command-(?:message|args))>[\s\S]*?<\/\1>/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!text) continue;
      turns += 1;
      session.date ??= record.timestamp?.slice(0, 10);
      session.project ??= record.cwd && basename(record.cwd);
      if (session.prompts.length < 5) session.prompts.push(text.slice(0, 200));
    }
    if (turns) console.log(JSON.stringify({ ...session, turns }));
  }
}

const args = process.argv.slice(2);
const options = {};
for (const name of ['through', 'since', 'note', 'link']) {
  const at = args.indexOf(`--${name}`);
  if (at === -1) continue;
  if (args[at + 1] === undefined) fail(`--${name} needs a value`);
  options[name] = args.splice(at, 2)[1];
}
const [command, path, ...rest] = args;

if (command === 'scan-local') {
  scanLocal(options.since && isoTime(options.since, '--since'));
} else if (!path) {
  fail(USAGE);
} else if (command === 'new') {
  if (existsSync(path)) fail(`${path} already exists`);
  save(path, { scannedThrough: null, entries: [], decisions: {} });
} else if (command === 'stats') {
  printStats(load(path));
} else if (command === 'add' && rest.length === 1) {
  const journal = load(path);
  const checked = JSON.parse(readFileSync(rest[0], 'utf8')).map(checkEntry);
  const problems = checked.filter((c) => c.problems).map((c) => c.problems);
  if (problems.length) fail(`Nothing was added.\n${problems.join('\n')}`);
  const byId = new Map(journal.entries.map((e) => [e.id, e]));
  const before = byId.size;
  for (const { entry } of checked) {
    const others = [...byId.values()];
    entry.category = spelling(others.map((e) => e.category), entry.category);
    entry.pattern = spelling([...Object.keys(journal.decisions), ...others.map((e) => e.pattern)], entry.pattern);
    byId.set(entry.id, entry);
  }
  journal.entries = [...byId.values()];
  if (options.through) journal.scannedThrough = isoTime(options.through, '--through');
  save(path, journal);
  console.log(`${byId.size - before} added, ${checked.length - (byId.size - before)} updated`);
} else if (command === 'decide' && rest.length === 2) {
  const journal = load(path);
  const pattern = spelling([...Object.keys(journal.decisions), ...journal.entries.map((e) => e.pattern)], rest[0]);
  const count = journal.entries.filter((e) => e.pattern === pattern).length;
  if (!count && !journal.decisions[pattern]) fail(`No entry has the pattern "${pattern}"`);
  if (rest[1] === 'none') delete journal.decisions[pattern];
  else if (!STATUSES.includes(rest[1])) fail(`Status must be one of: ${STATUSES.join(', ')}, none`);
  else journal.decisions[pattern] = { status: rest[1], date: new Date().toISOString().slice(0, 10), count, note: options.note, link: options.link };
  save(path, journal);
  console.log(`${pattern}: ${rest[1]}`);
} else {
  fail(USAGE);
}
