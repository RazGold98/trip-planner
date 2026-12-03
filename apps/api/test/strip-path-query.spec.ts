import { withoutStrayPathParam } from '../src/common/middleware/strip-path-query';

describe('withoutStrayPathParam (unit)', () => {
  it.each([
    ['/places/hotels/autocomplete?input=x&path=places', '/places/hotels/autocomplete?input=x'],
    ['/a?path=places%2Fhotels&input=x', '/a?input=x'],
    ['/a?path=one&input=x&path=two', '/a?input=x'],
    ['/a?path=only', '/a'],
    ['/a?pa%74h=encoded-key', '/a'],
    ['/a?path', '/a'],
  ])('removes the path key: %s', (url, expected) => {
    expect(withoutStrayPathParam(url)).toBe(expected);
  });

  it.each([
    '/a',
    '/a?input=x',
    '/a?input=caf%C3%A9&lang=he',
    '/a?input=a+b&pathway=1&mypath=2',
    '/a?q=%E0%A4%A',
  ])('leaves %s unchanged', (url) => {
    expect(withoutStrayPathParam(url)).toBe(url);
  });
});
