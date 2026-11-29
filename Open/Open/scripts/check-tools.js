'use strict';
// Runs before the installer is built and stops the build if the device tools are missing
// from resources/bin, so a broken installer can never be published by accident.
const fs = require('fs');
const path = require('path');

const platform = process.argv[2] || (process.platform === 'win32' ? 'win' : 'mac');
const ext = platform === 'win' ? '.exe' : '';
const dir = path.join(__dirname, '..', 'resources', 'bin');
const core = ['idevicerestore', 'irecovery', 'ideviceinfo', 'idevice_id'];
const optional = ['ideviceenterrecovery', 'idevicebackup2', 'idevicediagnostics', 'idevicecrashreport'];

const has = name => fs.existsSync(path.join(dir, name + ext));
const missingCore = core.filter(n => !has(n));
const missingOptional = optional.filter(n => !has(n));

console.log(`Device tools in ${dir}:`);
[...core, ...optional].forEach(n => console.log(`  ${has(n) ? 'found  ' : 'missing'} ${n}${ext}`));

if (missingOptional.length) console.warn(`Optional tools missing (the build continues): ${missingOptional.join(', ')}`);
if (missingCore.length) {
  console.error(`\nThe build was stopped. Required tools are missing: ${missingCore.join(', ')}.`);
  console.error('Run the "Build installers" workflow on GitHub, which collects them automatically,');
  console.error('or copy them into resources/bin yourself before building locally.');
  process.exit(1);
}
