// Runs after npm install and fetches the parts that ship inside the app (its updater) into app/node_modules.
// npm hands its own settings to scripts, and on Windows those send it back to this folder and it starts over, so they are left out here.
const { execSync } = require('child_process'), path = require('path');
if (process.env.BLIP_INSTALLING) process.exit(0);
const env = { BLIP_INSTALLING: '1' }; for (const [k, v] of Object.entries(process.env)) if (!/^(npm_|INIT_CWD$)/i.test(k) || /^npm_config_(cache|registry|proxy|https_proxy|cafile)$/i.test(k)) env[k] = v;
execSync('npm ci --no-audit --no-fund', { cwd: path.join(__dirname, '../app'), env, stdio: 'inherit' });
