import { describe, test, expect } from 'vitest';
import path from 'path';
import { CliError, resolveEpisodeDir, isValidIsoDate, validateMetadata } from './utils.js';

describe('utils', () => {
  describe('resolveEpisodeDir', () => {
    test('pads numeric episode numbers to 4 digits', () => {
      const result = resolveEpisodeDir('/tmp/episodes', '89');
      expect(result.episodeNumber).toBe('0089');
      expect(result.episodeDir).toBe(path.resolve('/tmp/episodes', '0089'));
    });

    test('rejects path traversal and non-numeric inputs', () => {
      expect(() => resolveEpisodeDir('/tmp/episodes', '../../etc')).toThrow(CliError);
      expect(() => resolveEpisodeDir('/tmp/episodes', 'abc')).toThrow(CliError);
      expect(() => resolveEpisodeDir('/tmp/episodes', '../0089')).toThrow(CliError);
    });
  });

  describe('isValidIsoDate', () => {
    test('accepts real calendar dates in YYYY-MM-DD format', () => {
      expect(isValidIsoDate('2026-12-26')).toBe(true);
      expect(isValidIsoDate('2024-02-29')).toBe(true);
    });

    test('rejects impossible calendar dates and malformed strings', () => {
      expect(isValidIsoDate('2026-02-31')).toBe(false);
      expect(isValidIsoDate('2026-13-01')).toBe(false);
      expect(isValidIsoDate('26-12-2026')).toBe(false);
      expect(isValidIsoDate('')).toBe(false);
    });
  });

  describe('validateMetadata', () => {
    test('passes valid metadata object', () => {
      expect(
        validateMetadata({
          recordingDate: '2026-12-26',
          videoId: 'abcdefghijk',
          tags: ['angular', 'signals']
        })
      ).toEqual({ valid: true, errors: [] });
    });

    test('reports invalid recordingDate, videoId, and tags', () => {
      const result = validateMetadata({
        recordingDate: '2026-02-31',
        videoId: '',
        tags: [123]
      });
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBe(3);
    });
  });
});
