// Raises the version everywhere it is written. Pushing the result to main makes GitHub build it, tag it and publish the release.
//   npm run bump patch   1.1.0 -> 1.1.1   small changes and fixes
//   npm run bump minor   1.1.0 -> 1.2.0   medium changes, new features
//   npm run bump major   1.1.0 -> 2.0.0   major stable releases
const fs = require('fs'), path = require('path'), root = path.join(__dirname, '..'), kind = process.argv[2], now = require('../package.json').version.split('.').map(Number);
const next = { patch: [now[0], now[1], now[2] + 1], minor: [now[0], now[1] + 1, 0], major: [now[0] + 1, 0, 0] }[kind]; if (!next) { console.error('Say which: npm run bump patch, minor or major'); process.exit(1); } const v = next.join('.');
for (const f of ['package.json', 'package-lock.json', 'app/package.json', 'app/package-lock.json']) { const p = path.join(root, f); if (!fs.existsSync(p)) continue; const j = JSON.parse(fs.readFileSync(p, 'utf8')); j.version = v; if (j.packages?.['']) j.packages[''].version = v; fs.writeFileSync(p, JSON.stringify(j, null, 2) + '\n'); }
const w = path.join(root, 'src/js/version.js'); fs.writeFileSync(w, fs.readFileSync(w, 'utf8').replace(/'[\d.]+'/, `'${v}'`));
const c = path.join(root, 'CHANGELOG.md'), t = fs.readFileSync(c, 'utf8'); if (!t.includes(`## ${v}\n`)) fs.writeFileSync(c, t.replace(/\n## /, `\n## ${v}\n\n- Say what changed here. This becomes the release notes that people see in blip.\n\n## `));
console.log(`blip is now ${v}. Write what changed under "## ${v}" in CHANGELOG.md, then commit and push to main.`);
