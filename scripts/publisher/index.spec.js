import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { publishEpisode } from './index.js';
import { CliError } from './utils.js';

describe('publishEpisode', () => {
  let tempDir;
  let originalEnv;

  beforeEach(() => {
    originalEnv = { ...process.env };
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'angularidades-pub-'));
    process.env.ANGULARIDADES_EPISODES_DIR = tempDir;
    process.env.YOUTUBE_CLIENT_ID = 'id';
    process.env.YOUTUBE_CLIENT_SECRET = 'secret';
    process.env.YOUTUBE_REFRESH_TOKEN = 'token';

    const epDir = path.join(tempDir, '0099');
    fs.mkdirSync(path.join(epDir, '2_publisher'), { recursive: true });
    fs.writeFileSync(
      path.join(epDir, 'metadata.json'),
      JSON.stringify({ recordingDate: '2026-12-26', videoId: 'abcdefghijk' })
    );
    fs.writeFileSync(path.join(epDir, '2_publisher', 'youtube_title_es.txt'), 'Test Title');
    fs.writeFileSync(path.join(epDir, '2_publisher', 'youtube_description_es.md'), 'Desc ES');
    fs.writeFileSync(path.join(epDir, '2_publisher', 'youtube_tags.txt'), 'angular');
  });

  afterEach(() => {
    process.env = originalEnv;
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  test('throws CliError when caption upload reports failures', async () => {
    const mockYoutubeApi = {
      initYouTube: vi.fn(() => ({})),
      fetchVideoDetails: vi.fn(async () => ({ snippet: { title: 'Old' }, localizations: {} })),
      downloadExistingCaptions: vi.fn(async () => {}),
      updateVideo: vi.fn(async () => {}),
      uploadCaptions: vi.fn(async () => [
        { code: 'es', name: 'Spanish', ok: false, error: 'quota' }
      ])
    };

    await expect(
      publishEpisode({ episode: '99', dryRun: false, doctor: false, youtubeApi: mockYoutubeApi })
    ).rejects.toThrow(CliError);

    expect(mockYoutubeApi.updateVideo).toHaveBeenCalledTimes(1);
    expect(mockYoutubeApi.uploadCaptions).toHaveBeenCalledTimes(1);
  });

  test('succeeds when video update and caption upload succeed', async () => {
    const mockYoutubeApi = {
      initYouTube: vi.fn(() => ({})),
      fetchVideoDetails: vi.fn(async () => ({ snippet: { title: 'Old' }, localizations: {} })),
      downloadExistingCaptions: vi.fn(async () => {}),
      updateVideo: vi.fn(async () => {}),
      uploadCaptions: vi.fn(async () => [{ code: 'es', name: 'Spanish', ok: true }])
    };

    await expect(
      publishEpisode({ episode: '99', dryRun: false, doctor: false, youtubeApi: mockYoutubeApi })
    ).resolves.toBeUndefined();
  });
});
