import fs from 'node:fs';
import path from 'node:path';

const dist = path.resolve('dist');
const htmlPath = path.join(dist, 'index.html');

function fail(message) {
  console.error(`Worker build verification failed: ${message}`);
  process.exit(1);
}

if (!fs.existsSync(htmlPath)) {
  fail('dist/index.html is missing. The Vite production build did not create the expected output.');
}

const html = fs.readFileSync(htmlPath, 'utf8');
if (html.includes('/src/main.tsx')) {
  fail('dist/index.html still points to /src/main.tsx. Cloudflare must deploy the Vite production build, not source files.');
}

const references = [...html.matchAll(/(?:src|href)=["']([^"']+)["']/g)]
  .map((match) => match[1])
  .filter((url) => url.startsWith('/') && !url.startsWith('//'));

const missing = references.filter((url) => {
  const filePath = path.resolve(dist, `.${decodeURIComponent(url.split(/[?#]/, 1)[0])}`);
  return !filePath.startsWith(`${dist}${path.sep}`) || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile();
});

if (missing.length) {
  fail(`the following files referenced by dist/index.html are missing from dist/:\n${missing.map((item) => `  - ${item}`).join('\n')}`);
}

const scripts = references.filter((url) => /\.m?js(?:[?#]|$)/i.test(url));
if (!scripts.length) {
  fail('no generated JavaScript bundle was found in dist/index.html.');
}

console.log(`Worker build verified: dist/index.html and ${references.length} referenced local asset(s) are present.`);
