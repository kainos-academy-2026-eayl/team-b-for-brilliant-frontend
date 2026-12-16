import { describe, expect, it } from 'vitest';
import { safeRedirect } from '../../utils/safeRedirect';

describe('safeRedirect', () => {
  it('allows local paths', () => {
    expect(safeRedirect('/orders?page=2')).toBe('/orders?page=2');
  });

  it('rejects absolute URLs', () => {
    expect(safeRedirect('https://evil.com')).toBe('/home');
  });

  it('rejects protocol-relative URLs', () => {
    expect(safeRedirect('//evil.com')).toBe('/home');
  });

  it('rejects protocol-relative URLs that name the placeholder origin', () => {
    expect(safeRedirect('//localhost/orders')).toBe('/home');
    expect(safeRedirect('/\\localhost/orders')).toBe('/home');
    expect(safeRedirect('/\t/localhost/orders')).toBe('/home');
  });

  it('rejects paths browsers normalise to another host', () => {
    expect(safeRedirect('/\t/evil.com')).toBe('/home');
    expect(safeRedirect('/\\evil.com')).toBe('/home');
    expect(safeRedirect('/.//evil.com')).toBe('/home');
  });

  it('falls back when missing', () => {
    expect(safeRedirect(undefined)).toBe('/home');
  });
});
