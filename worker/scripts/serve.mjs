// Serve only the public PWA, even when the checkout contains local secrets.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
const root = new URL('../../', import.meta.url);
const mime = {
  html: 'text/html',
  js: 'text/javascript',
  css: 'text/css',
  webmanifest: 'application/manifest+json',
  png: 'image/png',
  svg: 'image/svg+xml',
};
createServer(async (request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  if (path === '/' || path === '/teetimes') {
    response.writeHead(302, { Location: '/teetimes/' }).end();
    return;
  }
  const file = path.slice('/teetimes/'.length) || 'index.html';
  if (
    path.startsWith('/teetimes/') &&
    /^(index\.html|styles\.css|sw\.js|manifest\.webmanifest|js\/[a-z]+\.js|icons\/\w+\.(png|svg))$/.test(
      file,
    )
  ) {
    try {
      const data = await readFile(new URL(file, root));
      response
        .writeHead(200, { 'Content-Type': mime[file.split('.').pop()], 'Cache-Control': 'no-cache' })
        .end(data);
      return;
    } catch {}
  }
  response.writeHead(404).end();
}).listen(8080, 'localhost', () => console.log('Tee Times at http://localhost:8080/teetimes/'));
