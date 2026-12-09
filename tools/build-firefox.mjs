// Build an unpacked Firefox extension from the Chrome source without changing it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(import.meta.url);
const root = path.resolve(path.dirname(script), '..');
const source = path.join(root, 'chrome_extension');

export function buildFirefox(destination = path.join(root, 'dist', 'firefox')) {
  const manifestPath = path.join(source, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  manifest.background = { scripts: ['history-model.js', manifest.background.service_worker] };
  manifest.browser_specific_settings = {
    gecko: {
      id: 'calm-filter@charlottezhu1.github.io',
      strict_min_version: '140.0',
      data_collection_permissions: { required: ['none'] }
    },
    gecko_android: { strict_min_version: '142.0' }
  };

  fs.cpSync(source, destination, { recursive: true, filter: file => file !== manifestPath });
  const output = path.join(destination, 'manifest.json');
  fs.writeFileSync(output, JSON.stringify(manifest, null, 4) + '\n');
  return output;
}

if (process.argv[1] && path.resolve(process.argv[1]) === script) console.log(buildFirefox());
