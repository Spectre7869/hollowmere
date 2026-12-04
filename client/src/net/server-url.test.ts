import { describe, expect, it } from 'vitest';
import { COLYSEUS_PATH, apiUrl, serverEndpoints } from './server-url';

describe('serverEndpoints', () => {
  it('uses same-origin paths when VITE_WORLD_SERVER_URL is unset or blank', () => {
    for (const raw of [undefined, '', '  ']) {
      expect(serverEndpoints(raw)).toEqual({ apiBase: '', colyseusEndpoint: COLYSEUS_PATH });
    }
  });

  it('uses the server origin for the API and Colyseus when set', () => {
    expect(serverEndpoints('https://api.example.com/')).toEqual({
      apiBase: 'https://api.example.com',
      colyseusEndpoint: 'https://api.example.com',
    });
  });

  it('builds same-origin API URLs in this (unconfigured) test build', () => {
    expect(apiUrl('/api/me')).toBe('/api/me');
  });
});
