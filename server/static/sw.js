// Service worker for the Scramjet browser: hands the browser frame's requests to the page's
// Scramjet controller. Requests for GameHub itself are not touched.
importScripts('/controller/controller.sw.js');

self.addEventListener('fetch', (event) => {
  if ($scramjetController.shouldRoute(event)) event.respondWith($scramjetController.route(event));
});
