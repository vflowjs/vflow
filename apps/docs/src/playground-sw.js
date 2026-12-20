// The playground runs a container (@mimic-js/runtime) that needs a cross-origin isolated page, and a static host such
// as GitHub Pages cannot send the two headers that make a page one. This worker adds them to what the playground
// loads. It is registered for the addresses that start with `/playground` only: the page itself and the files of the
// runtime under `/playground-runtime/`; the rest of the site never goes through it.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  // The registry and other hosts answer the container with CORS, which isolation allows as it is.
  if (new URL(event.request.url).origin !== self.location.origin) return;

  event.respondWith(
    fetch(event.request).then((response) => {
      // A redirect of a navigation is opaque: the browser follows it, and the next request comes here again.
      if (response.status === 0) return response;

      const headers = new Headers(response.headers);
      headers.set('Cross-Origin-Opener-Policy', 'same-origin');
      headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
      headers.set('Cross-Origin-Resource-Policy', 'same-origin');

      return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    }),
  );
});
