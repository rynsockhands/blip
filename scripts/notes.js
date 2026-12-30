// Prints the CHANGELOG section for the current version, used as the release notes.
const fs = require('fs'), path = require('path'), v = require('../package.json').version, t = fs.readFileSync(path.join(__dirname, '../CHANGELOG.md'), 'utf8').replace(/\r/g, '');
const m = t.split(/^## /m).find(s => s.startsWith(v + '\n')), body = m?.slice(v.length).trim(); if (!body || body.includes('Say what changed here')) { console.error(`CHANGELOG.md has nothing written under "## ${v}" yet.`); process.exit(1); } console.log(body);
