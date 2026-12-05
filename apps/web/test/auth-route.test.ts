import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { initialAuthModal, redirectTarget } from '../src/landing/auth-route.ts';
import { HERO_CREDIT } from '../src/landing/hero-credit.ts';

describe('landing auth window', () => {
  it('is closed on /login without a redirect', () => {
    assert.equal(initialAuthModal('/login', null), null);
    assert.equal(initialAuthModal('/login', undefined), null);
    assert.equal(initialAuthModal('/login', { other: 1 }), null);
  });

  it('opens register on /register (also with a trailing slash)', () => {
    assert.equal(initialAuthModal('/register', null), 'register');
    assert.equal(initialAuthModal('/register/', { from: '/trips/1' }), 'register');
  });

  it('opens login when sent here from a protected page', () => {
    assert.equal(initialAuthModal('/login', { from: '/trips/abc' }), 'login');
    assert.equal(initialAuthModal('/login', { from: '/trips/new' }), 'login');
  });

  it('stays closed for the home page or an unsafe "from"', () => {
    assert.equal(initialAuthModal('/login', { from: '/' }), null);
    assert.equal(initialAuthModal('/login', { from: '//evil.example' }), null);
    assert.equal(initialAuthModal('/login', { from: 'https://evil.example' }), null);
    assert.equal(initialAuthModal('/login', { from: 42 }), null);
  });

  it('redirects back to the protected page, else home', () => {
    assert.equal(redirectTarget({ from: '/trips/abc?x=1' }), '/trips/abc?x=1');
    assert.equal(redirectTarget(null), '/');
    assert.equal(redirectTarget({ from: '//evil.example' }), '/');
    assert.equal(redirectTarget({ from: '/login' }), '/');
    assert.equal(redirectTarget({ from: '/register' }), '/');
  });

  it('has a complete hero credit', () => {
    assert.match(HERO_CREDIT.text, /Pexels/);
    assert.match(HERO_CREDIT.url, /^https:\/\/www\.pexels\.com\//);
  });
});
