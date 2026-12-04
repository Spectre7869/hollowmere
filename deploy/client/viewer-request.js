// CloudFront Function (runtime cloudfront-js-2.0), viewer-request event.
//
// - `/colyseus/*` (same-origin routing): strips the `/colyseus` prefix, because the
//   World_Server serves Colyseus matchmaking and the room WebSocket at its root.
// - `/` and Invite_Links `/s/{spaceId}`: served as `/index.html` (SPA fallback).
// - Everything else, including `/assets/*`, `/_app/*`, and `/fonts/*`, is passed through
//   unchanged, so a missing file is a real 404 from the bucket and never index.html.
//
// Kept in sync with the unit test in client/vite/viewer-request.test.ts.

// eslint-disable-next-line @typescript-eslint/no-unused-vars
function handler(event) {
  var request = event.request;
  var uri = request.uri;
  if (uri === '/colyseus' || uri.startsWith('/colyseus/')) {
    request.uri = uri.slice('/colyseus'.length) || '/';
    return request;
  }
  if (uri === '/' || uri.startsWith('/s/')) {
    request.uri = '/index.html';
  }
  return request;
}
