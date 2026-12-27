import { describe, test, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { parseCliArgs, runTranslateHelper } from './translate-helper.js';
import { CliError } from './utils.js';

describe('translate-helper', () => {
  let tempDir;
  let originalEnv;

  beforeEach(() => {
    originalEnv = process.env.ANGULARIDADES_EPISODES_DIR;
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'angularidades-trans-'));
    process.env.ANGULARIDADES_EPISODES_DIR = tempDir;

    const epDir = path.join(tempDir, '0099');
    fs.mkdirSync(path.join(epDir, '1_recording'), { recursive: true });
    fs.mkdirSync(path.join(epDir, '2_publisher'), { recursive: true });
    fs.writeFileSync(
      path.join(epDir, '1_recording', 'youtube_captions.sbv'),
      '0:00:00.000,0:00:02.000\nHola mundo\n\n0:00:02.000,0:00:04.000\nAngular Signals\n'
    );
  });

  afterEach(() => {
    if (originalEnv === undefined) delete process.env.ANGULARIDADES_EPISODES_DIR;
    else process.env.ANGULARIDADES_EPISODES_DIR = originalEnv;
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  describe('parseCliArgs', () => {
    test('parses command, language, and episode', () => {
      expect(parseCliArgs(['validate', 'es', '99'])).toEqual({
        command: 'validate',
        lang: 'es',
        episodeArg: '99'
      });
      expect(parseCliArgs(['dump', '99'])).toEqual({
        command: 'dump',
        lang: 'es',
        episodeArg: '99'
      });
    });

    test('rejects unknown language or invalid arguments', () => {
      expect(() => parseCliArgs(['validate', 'fr', '99'])).toThrow(CliError);
      expect(() => parseCliArgs(['invalid', 'es', '99'])).toThrow(CliError);
    });
  });

  test('dumps, validates, and builds aligned caption chunks', async () => {
    await runTranslateHelper('dump', 'es', '99');

    const chunkPath = path.join(tempDir, '0099', '1_recording', 'chunk-0-1.json');
    expect(fs.existsSync(chunkPath)).toBe(true);

    const esChunkPath = path.join(tempDir, '0099', '2_publisher', 'es-chunk-0-1.json');
    fs.writeFileSync(esChunkPath, JSON.stringify(['Hola mundo', 'Angular Signals']));

    await expect(runTranslateHelper('validate', 'es', '99')).resolves.toBeUndefined();
    await expect(runTranslateHelper('build', 'es', '99')).resolves.toBeUndefined();

    const outputPath = path.join(tempDir, '0099', '2_publisher', 'youtube_captions_es.sbv');
    expect(fs.existsSync(outputPath)).toBe(true);
    expect(fs.readFileSync(outputPath, 'utf8')).toContain('Angular Signals');
  });

  test('validate rejects malformed non-array JSON chunks and mismatches', async () => {
    const esChunkPath = path.join(tempDir, '0099', '2_publisher', 'es-chunk-0-1.json');
    fs.writeFileSync(esChunkPath, JSON.stringify({ not: 'an array' }));

    await expect(runTranslateHelper('validate', 'es', '99')).rejects.toThrow(CliError);

    fs.writeFileSync(esChunkPath, JSON.stringify(['only one']));
    await expect(runTranslateHelper('validate', 'es', '99')).rejects.toThrow(CliError);
  });
});
