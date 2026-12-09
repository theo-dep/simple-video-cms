import { describe, expect, it } from 'vitest';

import { DATE_VALIDATION_TOOLTIP, TEXT_VALIDATION_TOOLTIP, validateDate, validateText } from '../utils/validation.js';

describe('validation utils', () => {
  describe('validateText', () => {
    it('accepts plain letters and numbers', () => {
      expect(() => validateText('Hello World 123')).not.toThrow();
    });

    it('accepts allowed punctuation', () => {
      expect(() => validateText('Hello, world! How are you? (really) - yes: maybe; ok.')).not.toThrow();
    });

    it('accepts accented letters and marks', () => {
      expect(() => validateText('café résumé naïve')).not.toThrow();
    });

    it('accepts empty string', () => {
      expect(() => validateText('')).not.toThrow();
    });

    it('throws on disallowed special characters', () => {
      expect(() => validateText('hello@world')).toThrow('Special characters not allowed');
      expect(() => validateText('price: 10€')).toThrow('Special characters not allowed');
      expect(() => validateText('a#b')).toThrow('Special characters not allowed');
      expect(() => validateText('100%')).toThrow('Special characters not allowed');
    });
  });

  describe('validateDate', () => {
    it('accepts date-like strings with digits, slashes and dashes', () => {
      expect(() => validateDate('2024-01-15')).not.toThrow();
      expect(() => validateDate('15/01/2024')).not.toThrow();
      expect(() => validateDate('2024/01/15')).not.toThrow();
    });

    it('accepts empty string', () => {
      expect(() => validateDate('')).not.toThrow();
    });

    it('throws on letters or other characters', () => {
      expect(() => validateDate('2024-01-15T10:00')).toThrow('Date format invalid');
      expect(() => validateDate('abc')).toThrow('Date format invalid');
      expect(() => validateDate('2024.01.15')).toThrow('Date format invalid');
    });
  });

  it('exports tooltip constants', () => {
    expect(TEXT_VALIDATION_TOOLTIP).toBe('Only letters, numbers, . , ! ? \' " ( ) - _ : ; allowed');
    expect(DATE_VALIDATION_TOOLTIP).toBe('Numbers, / and - only');
  });
});
