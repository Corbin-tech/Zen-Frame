// Zen Frame offline-first Service Worker (same-origin static shell and bundled assets only).
const CACHE_NAME = 'zen-frame-v2';
const CORE_ASSETS = [
	'/',
	'/favicon.svg',
	'/site.webmanifest',
	'/mascot/koke-idle-sheet.png',
	'/mascot/koke-rest-sheet.png',
];

self.addEventListener('install', (event) => {
	event.waitUntil(
		caches
			.open(CACHE_NAME)
			.then((cache) => cache.addAll(CORE_ASSETS))
			.catch(() => undefined)
			.then(() => self.skipWaiting())
	);
});

self.addEventListener('activate', (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((keys) =>
				Promise.all(
					keys
						.filter((key) => key.startsWith('zen-frame-') && key !== CACHE_NAME)
						.map((key) => caches.delete(key))
				)
			)
			.then(() => self.clients.claim())
	);
});

self.addEventListener('fetch', (event) => {
	const { request } = event;
	if (request.method !== 'GET') return;

	const url = new URL(request.url);
	if (url.origin !== self.location.origin) return;

	// Navigations: network-first so updates arrive immediately when online, with offline fallback.
	if (request.mode === 'navigate') {
		event.respondWith(
			fetch(request)
				.then((response) => {
					if (response && response.ok && response.type === 'basic') {
						const copy = response.clone();
						caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => undefined);
					}
					return response;
				})
				.catch(() =>
					caches.match(request).then((cached) => cached || caches.match('/'))
				)
		);
		return;
	}

	// Hashed Astro/Vite bundles are immutable: cache-first.
	if (url.pathname.startsWith('/_astro/')) {
		event.respondWith(
			caches.match(request).then((cached) => {
				if (cached) return cached;
				return fetch(request).then((response) => {
					if (response && response.ok && response.type === 'basic') {
						const copy = response.clone();
						caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => undefined);
					}
					return response;
				});
			})
		);
		return;
	}

	// Other same-origin static files (icons, manifest, pages): stale-while-revalidate.
	event.respondWith(
		caches.match(request).then((cached) => {
			const network = fetch(request)
				.then((response) => {
					if (response && response.ok && response.type === 'basic') {
						const copy = response.clone();
						caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => undefined);
					}
					return response;
				})
				.catch(() => cached);
			return cached || network;
		})
	);
});
