// E-Circuit offline service worker.
// - Install: caches the app shell (index.html and every file it links to).
// - Pages: network first, falling back to the cached page when offline.
// - Scripts, styles, images, icons: cache first, stored as they are fetched.
// - Narration (narration/*.mp3): cache first, stored on first use, so a lesson
//   that has been played once works offline. Range requests (audio seeking)
//   are answered from the stored full file.
// Everything is relative to this file, so it works from any sub-folder path.

const VERSION = 'v1';
const SHELL_CACHE = `ecircuit-shell-${VERSION}`;
const MEDIA_CACHE = `ecircuit-media-${VERSION}`;
const PAGE_KEY = './index.html';

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const shell = await caches.open(SHELL_CACHE);
    const pageRes = await fetch(PAGE_KEY, { cache: 'reload' });
    if (!pageRes.ok) throw new Error('shell fetch failed');
    const html = await pageRes.clone().text();
    await shell.put(PAGE_KEY, pageRes);
    const urls = new Set(['./', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png']);
    for (const m of html.matchAll(/(?:src|href)="(\.\/[^"]+)"/g)) urls.add(m[1]);
    await Promise.all([...urls].map(async (u) => {
      try {
        const res = await fetch(u, { cache: 'reload' });
        if (res.ok) await shell.put(u, res);
      } catch (_) { /* a missing optional file must not block install */ }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = new Set([SHELL_CACHE, MEDIA_CACHE]);
    for (const name of await caches.keys()) {
      if (name.startsWith('ecircuit-') && !keep.has(name)) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

function isNarration(url) {
  return url.pathname.includes('/narration/') && url.pathname.endsWith('.mp3');
}

async function pageResponse(request) {
  const shell = await caches.open(SHELL_CACHE);
  try {
    const res = await fetch(request);
    if (res.ok) shell.put(PAGE_KEY, res.clone());
    return res;
  } catch (_) {
    const cached = await shell.match(PAGE_KEY);
    return cached || Response.error();
  }
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request.url);
  if (hit) return hit;
  const res = await fetch(request.url);
  if (res.ok) cache.put(request.url, res.clone());
  return res;
}

async function mediaResponse(request) {
  // Always store and read the full file (no Range header), then slice if asked.
  const cache = await caches.open(MEDIA_CACHE);
  let full = await cache.match(request.url);
  if (!full) {
    const res = await fetch(request.url);
    if (!res.ok) return res;
    await cache.put(request.url, res.clone());
    full = res;
  }
  if (request.method === 'HEAD') {
    return new Response(null, { status: 200, headers: full.headers });
  }
  const range = request.headers.get('range');
  if (!range) return full;
  const bytes = await full.arrayBuffer();
  const size = bytes.byteLength;
  const m = /bytes=(\d*)-(\d*)/.exec(range);
  if (!m) return new Response(bytes, { status: 200, headers: full.headers });
  let start;
  let end;
  if (m[1] === '') {
    start = Math.max(0, size - parseInt(m[2], 10));
    end = size - 1;
  } else {
    start = parseInt(m[1], 10);
    end = m[2] === '' ? size - 1 : Math.min(parseInt(m[2], 10), size - 1);
  }
  const headers = new Headers(full.headers);
  headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
  headers.set('Content-Length', String(end - start + 1));
  headers.set('Accept-Ranges', 'bytes');
  return new Response(bytes.slice(start, end + 1), { status: 206, headers });
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' && request.method !== 'HEAD') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(pageResponse(request));
    return;
  }
  if (isNarration(url)) {
    event.respondWith(mediaResponse(request));
    return;
  }
  if (request.method === 'GET') {
    event.respondWith(cacheFirst(request, SHELL_CACHE).catch(() => caches.match(request.url)));
  }
});
