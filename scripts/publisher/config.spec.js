import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import * as p from '@clack/prompts';
import { resolveConfig } from './config.js';
import { CancelledError } from './utils.js';

vi.mock('@clack/prompts', () => {
  const select = vi.fn();
  const confirm = vi.fn();
  const cancel = vi.fn();
  const isCancel = vi.fn((val) => val === '__CANCEL__');
  const log = {
    error: vi.fn(),
    warn: vi.fn()
  };
  return {
    select,
    confirm,
    cancel,
    isCancel,
    log,
    default: {
      select,
      confirm,
      cancel,
      isCancel,
      log
    }
  };
});

describe('config', () => {
  let originalEnv;

  beforeEach(() => {
    originalEnv = { ...process.env };
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  test('should resolve configuration with explicit options override (no interactive prompts)', async () => {
    const mockEpisodesDir = path.join(import.meta.dirname, '../../episodes');

    vi.spyOn(fs, 'existsSync').mockImplementation((target) => target.startsWith(mockEpisodesDir));
    vi.spyOn(fs, 'readdirSync').mockReturnValue(['0088', '0089']);
    vi.spyOn(fs, 'lstatSync').mockReturnValue({ isDirectory: () => true });

    const config = await resolveConfig({
      episode: '89',
      dryRun: true,
      doctor: false,
      prompts: p
    });

    expect(config.isDryRun).toBe(true);
    expect(config.isDoctor).toBe(false);
    expect(config.episodeDir).toContain('0089');
  });

  test('should resolve "latest" to the highest numbered directory', async () => {
    const mockEpisodesDir = path.join(import.meta.dirname, '../../episodes');

    vi.spyOn(fs, 'existsSync').mockImplementation((target) => target.startsWith(mockEpisodesDir));
    vi.spyOn(fs, 'readdirSync').mockReturnValue(['0088', '0090', '0089']);
    vi.spyOn(fs, 'lstatSync').mockReturnValue({ isDirectory: () => true });

    const config = await resolveConfig({
      episode: 'latest',
      dryRun: false,
      doctor: true,
      prompts: p
    });

    expect(config.isDoctor).toBe(true);
    expect(config.episodeDir).toContain('0090');
  });

  test('should prompt with select menu if episode is not provided', async () => {
    const mockEpisodesDir = path.join(import.meta.dirname, '../../episodes');

    vi.spyOn(fs, 'existsSync').mockImplementation((target) => target.startsWith(mockEpisodesDir));
    vi.spyOn(fs, 'readdirSync').mockReturnValue(['0089']);
    vi.spyOn(fs, 'lstatSync').mockReturnValue({ isDirectory: () => true });

    p.select.mockResolvedValue('89');

    const config = await resolveConfig({
      dryRun: true,
      doctor: false,
      prompts: p
    });

    expect(p.select).toHaveBeenCalled();
    expect(config.episodeDir).toContain('0089');
  });

  test('should throw CancelledError if select menu is cancelled', async () => {
    const mockEpisodesDir = path.join(import.meta.dirname, '../../episodes');

    vi.spyOn(fs, 'existsSync').mockImplementation((target) => target.startsWith(mockEpisodesDir));
    vi.spyOn(fs, 'readdirSync').mockReturnValue(['0089']);
    vi.spyOn(fs, 'lstatSync').mockReturnValue({ isDirectory: () => true });

    p.select.mockResolvedValue('__CANCEL__');

    await expect(
      resolveConfig({
        dryRun: true,
        doctor: false,
        prompts: p
      })
    ).rejects.toBeInstanceOf(CancelledError);

    expect(p.cancel).toHaveBeenCalled();
  });

  test('should warn and prompt if modifying an older episode (not dryRun, not doctor)', async () => {
    const mockEpisodesDir = path.join(import.meta.dirname, '../../episodes');

    vi.spyOn(fs, 'existsSync').mockImplementation((target) => target.startsWith(mockEpisodesDir));
    vi.spyOn(fs, 'readdirSync').mockReturnValue(['0090', '0089']);
    vi.spyOn(fs, 'lstatSync').mockReturnValue({ isDirectory: () => true });

    p.confirm.mockResolvedValue(true);

    const config = await resolveConfig({
      episode: '89',
      dryRun: false,
      doctor: false,
      prompts: p
    });

    expect(p.confirm).toHaveBeenCalled();
    expect(config.episodeDir).toContain('0089');
  });

  test('should throw CancelledError if older episode warning prompt is rejected', async () => {
    const mockEpisodesDir = path.join(import.meta.dirname, '../../episodes');

    vi.spyOn(fs, 'existsSync').mockImplementation((target) => target.startsWith(mockEpisodesDir));
    vi.spyOn(fs, 'readdirSync').mockReturnValue(['0090', '0089']);
    vi.spyOn(fs, 'lstatSync').mockReturnValue({ isDirectory: () => true });

    p.confirm.mockResolvedValue(false);

    await expect(
      resolveConfig({
        episode: '89',
        dryRun: false,
        doctor: false,
        prompts: p
      })
    ).rejects.toBeInstanceOf(CancelledError);

    expect(p.confirm).toHaveBeenCalled();
    expect(p.cancel).toHaveBeenCalled();
  });
});
