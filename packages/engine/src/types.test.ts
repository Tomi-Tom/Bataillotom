import { describe, it, expect } from 'vitest';
import { IllegalActionError, elementAt } from './types.js';

describe('IllegalActionError', () => {
  it('porte son nom', () => {
    expect(new IllegalActionError('x').name).toBe('IllegalActionError');
  });
});

describe('elementAt', () => {
  it('renvoie la valeur à l\'index', () => {
    expect(elementAt(['a', 'b'], 1, 'siège')).toBe('b');
  });
  it('lève RangeError hors bornes', () => {
    expect(() => elementAt(['a'], 5, 'siège')).toThrow(RangeError);
  });
});
