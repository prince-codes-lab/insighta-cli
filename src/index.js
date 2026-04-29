#!/usr/bin/env node
'use strict';

const { program } = require('commander');
const chalk       = require('chalk');
const ora         = require('ora');
const Table       = require('cli-table3');
const http        = require('http');
const crypto      = require('crypto');
const open        = require('open');
const fs          = require('fs');
const path        = require('path');
const axios       = require('axios');
const creds       = require('./credentials');
const api         = require('./api');

const BASE_URL = process.env.INSIGHTA_API_URL || 'https://hng14task2.pxxl.click';

// ── Helpers ───────────────────────────────────────────────────────────────────

function randomBase64url(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function sha256Base64url(str) {
  return crypto.createHash('sha256').update(str).digest('base64url');
}

function requireAuth() {
  const stored = creds.load();
  if (!stored?.access_token) {
    console.error(chalk.red('✖  Not logged in. Run: insighta login'));
    process.exit(1);
  }
  return stored;
}

function printTable(columns, rows) {
  if (!rows.length) {
    console.log(chalk.dim('  No results found.'));
    return;
  }
  const table = new Table({
    head:  columns.map(c => chalk.cyan(c)),
    style: { head: [], border: [] },
  });
  rows.forEach(r => table.push(r));
  console.log(table.toString());
}

function handleError(err) {
  const msg = err.response?.data?.message || err.message || 'Unknown error';
  console.error(chalk.red('✖  Error:'), msg);
  process.exit(1);
}

// ── insighta login ────────────────────────────────────────────────────────────

async function login() {
  const spinner = ora('Starting GitHub OAuth flow...').start();

  const codeVerifier  = randomBase64url(32);
  const codeChallenge = sha256Base64url(codeVerifier);
  const state         = randomBase64url(16);

  // Start local server to capture the OAuth callback
  const server = http.createServer();
  await new Promise(resolve => server.listen(9876, resolve));

  const authUrl =
    `${BASE_URL}/auth/github?state=${state}&code_challenge=${codeChallenge}&source=cli`;

  spinner.text = 'Opening browser for GitHub login...';
  await open(authUrl);
  spinner.text = 'Waiting for GitHub callback (2 min timeout)...';

  const { code, returnedState } = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      server.close();
      reject(new Error('Login timed out. Please try again.'));
    }, 2 * 60 * 1000);

    server.on('request', (req, res) => {
      const url    = new URL(req.url, 'http://localhost:9876');
      const code   = url.searchParams.get('code');
      const rState = url.searchParams.get('state');

      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(`<html><body style="font-family:sans-serif;text-align:center;padding:60px;background:#0f1117;color:#e2e8f0">
        <h2 style="color:#22c55e">✅ Login successful!</h2>
        <p>You can close this tab and return to your terminal.</p>
      </body></html>`);

      clearTimeout(timeout);
      server.close();
      resolve({ code, returnedState: rState });
    });
  });

  // Validate state — prevents CSRF
  if (returnedState !== state) {
    spinner.fail('State mismatch — possible CSRF attack. Aborting.');
    process.exit(1);
  }

  spinner.text = 'Exchanging code for tokens...';

  try {
    const { data } = await axios.get(`${BASE_URL}/auth/github/callback`, {
      params: { code, state, code_verifier: codeVerifier },
    });

    creds.save({
      access_token:  data.access_token,
      refresh_token: data.refresh_token,
      user:          data.user,
    });

    spinner.succeed(
      chalk.green(`Logged in as `) +
      chalk.bold(`@${data.user.username}`) +
      chalk.dim(` (${data.user.role})`)
    );
  } catch (err) {
    spinner.fail('Login failed.');
    handleError(err);
  }
}

// ── insighta logout ───────────────────────────────────────────────────────────

async function logout() {
  requireAuth();
  const spinner = ora('Logging out...').start();
  try {
    await api.post('/auth/logout');
  } catch {
    // If server call fails, still clear locally
  } finally {
    creds.clear();
    spinner.succeed('Logged out successfully.');
  }
}

// ── insighta whoami ───────────────────────────────────────────────────────────

async function whoami() {
  requireAuth();
  const spinner = ora('Fetching profile...').start();
  try {
    const { data } = await api.get('/auth/me');
    spinner.stop();
    const u = data.data;
    printTable(['Field', 'Value'], [
      ['Username',    `@${u.username}`],
      ['Email',       u.email || '—'],
      ['Role',        chalk.yellow(u.role)],
      ['Active',      u.is_active ? chalk.green('yes') : chalk.red('no')],
      ['Last Login',  u.last_login_at ? new Date(u.last_login_at).toLocaleString() : '—'],
      ['Member Since', new Date(u.created_at).toLocaleDateString()],
    ]);
  } catch (err) { spinner.fail(); handleError(err); }
}

// ── insighta profiles list ────────────────────────────────────────────────────

async function profilesList(opts) {
  requireAuth();
  const spinner = ora('Fetching profiles...').start();
  try {
    const params = {
      page:    opts.page  || 1,
      limit:   opts.limit || 10,
      sort_by: opts.sortBy || 'created_at',
      order:   opts.order  || 'desc',
    };
    if (opts.gender)   params.gender    = opts.gender;
    if (opts.country)  params.country_id = opts.country;
    if (opts.ageGroup) params.age_group  = opts.ageGroup;
    if (opts.minAge)   params.min_age    = opts.minAge;
    if (opts.maxAge)   params.max_age    = opts.maxAge;

    const { data } = await api.get('/api/profiles', { params });
    spinner.stop();

    console.log(chalk.dim(
      `\n  Page ${data.page} of ${data.total_pages} — ${data.total} total profiles\n`
    ));

    printTable(
      ['#', 'Name', 'Gender', 'Age', 'Age Group', 'Country', 'Confidence'],
      data.data.map((p, i) => [
        chalk.dim(((data.page - 1) * data.limit) + i + 1),
        p.name,
        p.gender === 'male' ? chalk.blue(p.gender) : chalk.magenta(p.gender),
        p.age,
        p.age_group,
        `${p.country_name} (${p.country_id})`,
        `${(p.gender_probability * 100).toFixed(0)}%`,
      ])
    );

    if (data.links.next) {
      console.log(chalk.dim(`\n  Next page: insighta profiles list --page ${data.page + 1}\n`));
    }
  } catch (err) { spinner.fail(); handleError(err); }
}

// ── insighta profiles get <id> ────────────────────────────────────────────────

async function profilesGet(id) {
  requireAuth();
  if (!id) { console.error(chalk.red('✖  Profile ID is required.')); process.exit(1); }

  const spinner = ora(`Fetching profile ${id}...`).start();
  try {
    // Use the list endpoint filtered by searching — backend doesn't have GET /profiles/:id
    // so we query and find the match
    const { data } = await api.get('/api/profiles', {
      params: { limit: 50 },
    });

    const profile = data.data.find(p => p.id === id);
    if (!profile) {
      spinner.fail(`No profile found with id: ${id}`);
      process.exit(1);
    }

    spinner.stop();
    printTable(['Field', 'Value'], [
      ['ID',                  profile.id],
      ['Name',                profile.name],
      ['Gender',              profile.gender],
      ['Gender Confidence',   `${(profile.gender_probability * 100).toFixed(1)}%`],
      ['Age',                 profile.age],
      ['Age Group',           profile.age_group],
      ['Country',             profile.country_name],
      ['Country Code',        profile.country_id],
      ['Country Confidence',  `${(profile.country_probability * 100).toFixed(1)}%`],
      ['Created At',          new Date(profile.created_at).toLocaleString()],
    ]);
  } catch (err) { spinner.fail(); handleError(err); }
}

// ── insighta profiles search ──────────────────────────────────────────────────

async function profilesSearch(query, opts) {
  requireAuth();
  const spinner = ora(`Searching: "${query}"...`).start();
  try {
    const { data } = await api.get('/api/profiles/search', {
      params: { q: query, page: opts.page || 1, limit: opts.limit || 10 },
    });
    spinner.stop();

    console.log(chalk.dim(`\n  ${data.total} result(s) for "${query}"\n`));

    printTable(
      ['Name', 'Gender', 'Age', 'Age Group', 'Country'],
      data.data.map(p => [
        p.name,
        p.gender === 'male' ? chalk.blue(p.gender) : chalk.magenta(p.gender),
        p.age,
        p.age_group,
        `${p.country_name} (${p.country_id})`,
      ])
    );
  } catch (err) { spinner.fail(); handleError(err); }
}

// ── insighta profiles create ──────────────────────────────────────────────────

async function profilesCreate(opts) {
  requireAuth();
  const spinner = ora(`Creating profile for "${opts.name}"...`).start();
  try {
    const { data } = await api.post('/api/profiles', { name: opts.name });
    spinner.succeed(chalk.green('Profile created!'));
    const p = data.data;
    printTable(['Field', 'Value'], [
      ['ID',                 p.id],
      ['Name',               p.name],
      ['Gender',             `${p.gender} (${(p.gender_probability * 100).toFixed(1)}% confidence)`],
      ['Age',                `${p.age} — ${p.age_group}`],
      ['Country',            `${p.country_name} (${p.country_id})`],
      ['Country Confidence', `${(p.country_probability * 100).toFixed(1)}%`],
      ['Created At',         new Date(p.created_at).toLocaleString()],
    ]);
  } catch (err) { spinner.fail(); handleError(err); }
}

// ── insighta profiles export ──────────────────────────────────────────────────

async function profilesExport(opts) {
  requireAuth();
  const spinner = ora('Exporting profiles to CSV...').start();
  try {
    const params = {};
    if (opts.gender)   params.gender     = opts.gender;
    if (opts.country)  params.country_id  = opts.country;
    if (opts.ageGroup) params.age_group   = opts.ageGroup;
    if (opts.minAge)   params.min_age     = opts.minAge;
    if (opts.maxAge)   params.max_age     = opts.maxAge;

    const response = await api.get('/api/profiles/export', {
      params,
      responseType: 'text',
    });

    const disposition = response.headers?.['content-disposition'] || '';
    const match       = disposition.match(/filename="(.+?)"/);
    const filename    = match ? match[1] : `profiles_${Date.now()}.csv`;
    const dest        = path.join(process.cwd(), filename);

    fs.writeFileSync(dest, response.data, 'utf8');
    spinner.succeed(chalk.green(`Exported ${response.data.split('\n').length - 1} profiles to:`));
    console.log(chalk.bold(`  ${dest}\n`));
  } catch (err) { spinner.fail(); handleError(err); }
}

// ── CLI definition ────────────────────────────────────────────────────────────

program
  .name('insighta')
  .description('Insighta Labs+ CLI — Demographic Intelligence Platform')
  .version('1.0.0');

program.command('login')
  .description('Authenticate via GitHub OAuth')
  .action(login);

program.command('logout')
  .description('Revoke tokens and sign out')
  .action(logout);

program.command('whoami')
  .description('Show your account details')
  .action(whoami);

const profiles = program.command('profiles').description('Manage profiles');

profiles
  .command('list')
  .description('List profiles with optional filters')
  .option('--gender <gender>',    'Filter: male or female')
  .option('--country <code>',     'Filter: ISO country code (e.g. NG)')
  .option('--age-group <group>',  'Filter: child, teenager, adult, senior')
  .option('--min-age <n>',        'Filter: minimum age')
  .option('--max-age <n>',        'Filter: maximum age')
  .option('--sort-by <field>',    'Sort: age | created_at | gender_probability')
  .option('--order <dir>',        'Order: asc | desc')
  .option('--page <n>',           'Page number (default: 1)')
  .option('--limit <n>',          'Results per page, max 50 (default: 10)')
  .action(profilesList);

profiles
  .command('get <id>')
  .description('Get a single profile by ID')
  .action(profilesGet);

profiles
  .command('search <query>')
  .description('Natural language search (e.g. "young males from nigeria")')
  .option('--page <n>',  'Page number (default: 1)')
  .option('--limit <n>', 'Results per page (default: 10)')
  .action(profilesSearch);

profiles
  .command('create')
  .description('Create a new profile by name (admin only)')
  .requiredOption('--name <name>', 'Full name to enrich and store')
  .action(profilesCreate);

profiles
  .command('export')
  .description('Export profiles as a CSV file')
  .option('--gender <gender>',   'Filter: male or female')
  .option('--country <code>',    'Filter: ISO country code')
  .option('--age-group <group>', 'Filter: child, teenager, adult, senior')
  .option('--min-age <n>',       'Filter: minimum age')
  .option('--max-age <n>',       'Filter: maximum age')
  .action(profilesExport);

program.parse(process.argv);
