const fs = require('fs');
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
pkg.version = '0.9.0';
if (!pkg.scripts.test.includes('test/onboarding.test.mjs')) pkg.scripts.test += ' test/onboarding.test.mjs';
fs.writeFileSync('package.json', JSON.stringify(pkg, null, 2) + '\n');
const lock = JSON.parse(fs.readFileSync('package-lock.json', 'utf8'));
lock.version = '0.9.0';
if (lock.packages && lock.packages['']) lock.packages[''].version = '0.9.0';
fs.writeFileSync('package-lock.json', JSON.stringify(lock, null, 2) + '\n');
