import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

function collectFilesSorted(dirPath: string, rootDir: string, out: string[]): void {
  if (!fs.existsSync(dirPath)) return;
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    const rel = path.relative(rootDir, full).replace(/\\/g, '/');
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === 'dev-dist') {
        continue;
      }
      if (rel === 'src/assets') {
        // Record asset names & byte sizes without reading large binaries on every poll
        const assetEntries = fs.readdirSync(full, { withFileTypes: true });
        assetEntries.sort((a, b) => a.name.localeCompare(b.name));
        for (const a of assetEntries) {
          if (a.isFile()) {
            const st = fs.statSync(path.join(full, a.name));
            out.push(`ASSET:${rel}/${a.name}:${st.size}`);
          }
        }
        continue;
      }
      collectFilesSorted(full, rootDir, out);
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
}

export function computeAppVersionHash(rootDir: string): string {
  const hash = crypto.createHash('sha256');
  const srcDir = path.join(rootDir, 'src');

  if (fs.existsSync(srcDir)) {
    const items: string[] = [];
    for (const rootFile of ['index.html', 'package.json', 'metadata.json']) {
      const p = path.join(rootDir, rootFile);
      if (fs.existsSync(p)) items.push(p);
    }
    collectFilesSorted(srcDir, rootDir, items);

    for (const item of items) {
      if (item.startsWith('ASSET:')) {
        hash.update(item);
        hash.update('\0');
        continue;
      }
      const rel = path.relative(rootDir, item).replace(/\\/g, '/');
      hash.update(rel);
      hash.update('\0');
      hash.update(fs.readFileSync(item));
      hash.update('\0');
    }
    return hash.digest('hex').slice(0, 16);
  }

  for (const fallbackRel of ['dist/index.html', 'downloads/looply-web-app.zip']) {
    const p = path.join(rootDir, fallbackRel);
    if (fs.existsSync(p)) {
      hash.update(fallbackRel);
      hash.update(fs.readFileSync(p));
      return hash.digest('hex').slice(0, 16);
    }
  }

  return '1.0.0';
}
