import {
  buildGoogleRedirectUrl,
  resolvePublicOAuthReturnPath,
  sanitizeOAuthReturnPath,
} from './google-oauth-redirect.util';

describe('google-oauth-redirect.util', () => {
  it('keeps safe internal paths and falls back to the root otherwise', () => {
    expect(sanitizeOAuthReturnPath(' /personagem ')).toBe('/personagem');
    expect(sanitizeOAuthReturnPath()).toBe('/');
    expect(sanitizeOAuthReturnPath('https://evil.example/roubo')).toBe('/');
    expect(sanitizeOAuthReturnPath('//evil.example')).toBe('/');
  });

  it('only exposes public return paths on error redirects', () => {
    expect(resolvePublicOAuthReturnPath('/inicio')).toBe('/inicio');
    expect(resolvePublicOAuthReturnPath('/admin')).toBe('/');
  });

  it('joins the base without duplicated slashes and appends the query', () => {
    expect(buildGoogleRedirectUrl('http://127.0.0.1:4200///', '/inicio')).toBe(
      'http://127.0.0.1:4200/inicio',
    );
    expect(
      buildGoogleRedirectUrl('http://127.0.0.1:4200/', '/', {
        authError: 'google_cancelled',
      }),
    ).toBe('http://127.0.0.1:4200/?authError=google_cancelled');
  });
});
