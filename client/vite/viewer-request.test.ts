import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

interface ViewerRequest {
  uri: string;
}
type Handler = (event: { request: ViewerRequest }) => ViewerRequest;

// The CloudFront Function is a plain script with a top-level `handler`, as CloudFront requires.
const source = readFileSync(
  new URL('../../deploy/client/viewer-request.js', import.meta.url),
  'utf8',
);
const handler = new Function(`${source}\nreturn handler;`)() as Handler;
const route = (uri: string) => handler({ request: { uri } }).uri;

describe('CloudFront viewer-request function', () => {
  it('serves index.html for the root and Invite_Links', () => {
    expect(route('/')).toBe('/index.html');
    expect(route('/s/abc123')).toBe('/index.html');
    expect(route('/s/abc123/')).toBe('/index.html');
  });

  it('passes missing or present asset and bundle files through, so a missing one is a 404', () => {
    for (const uri of [
      '/assets/missing.png',
      '/assets/maps/hollowmere-office.json',
      '/_app/index-abc.js',
      '/_app/missing.js',
      '/fonts/gothic.woff2',
      '/index.html',
      '/unknown',
    ]) {
      expect(route(uri)).toBe(uri);
    }
  });

  it('strips the /colyseus prefix for the World_Server', () => {
    expect(route('/colyseus/matchmake/joinOrCreate/space')).toBe('/matchmake/joinOrCreate/space');
    expect(route('/colyseus/abc/room1')).toBe('/abc/room1');
    expect(route('/colyseus')).toBe('/');
  });
});
