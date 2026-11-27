// Leaves out of the app what the game no longer loads (the old look-dev room, two models that
// were never placed), so the APK is smaller. Run after `vite build`, before `cap sync`.
import { rmSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const dist = new URL('../../dist/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const gone = [];
const rm = (p) => {
  const full = join(dist, p);
  if (existsSync(full)) {
    rmSync(full, { recursive: true, force: true });
    gone.push(p);
  }
};
for (const f of readdirSync(join(dist, 'assets/rooms'))) if (f.startsWith('lookdev')) rm(`assets/rooms/${f}`);
rm('assets/models/industrial_caged_sconce');
rm('assets/models/modular_industrial_pipes_01');
// (an APK left in dist to download over Wi-Fi must never end up inside the next APK)
for (const f of readdirSync(dist)) if (f.endsWith('.apk')) rm(f);
console.log(`pruned ${gone.length} unused paths from dist`);
