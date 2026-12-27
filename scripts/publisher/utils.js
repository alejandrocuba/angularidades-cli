import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

export class CliError extends Error {
  constructor(message, exitCode = 1) {
    super(message);
    this.name = 'CliError';
    this.exitCode = exitCode;
  }
}

export class CancelledError extends CliError {
  constructor(message = 'Operation cancelled.') {
    super(message, 0);
    this.name = 'CancelledError';
  }
}

export function getEpisodesDir() {
  return process.env.ANGULARIDADES_EPISODES_DIR || path.join(import.meta.dirname, '../../episodes');
}

export function listEpisodeFolders(episodesDir, { order = 'desc' } = {}) {
  const folders = fs
    .readdirSync(episodesDir)
    .filter((f) => fs.lstatSync(path.join(episodesDir, f)).isDirectory() && /^\d+$/.test(f));

  folders.sort((a, b) =>
    order === 'asc' ? parseInt(a, 10) - parseInt(b, 10) : parseInt(b, 10) - parseInt(a, 10)
  );
  return folders;
}

export function normalizeEpisodeNumber(episodeInput) {
  if (episodeInput === null || episodeInput === undefined) {
    throw new CliError('Episode identifier is required.');
  }
  const raw = String(episodeInput).trim();
  if (!/^\d+$/.test(raw)) {
    throw new CliError(`Invalid episode number "${raw}". Expected digits only.`);
  }
  return raw.padStart(4, '0');
}

export function resolveEpisodeDir(episodesDir, episodeInput) {
  const episodeNumber = normalizeEpisodeNumber(episodeInput);
  const resolvedBase = path.resolve(episodesDir);
  const resolvedDir = path.resolve(resolvedBase, episodeNumber);

  if (!resolvedDir.startsWith(resolvedBase + path.sep)) {
    throw new CliError(`Episode path "${episodeInput}" escapes the episodes directory.`);
  }

  return { episodeNumber, episodeDir: resolvedDir };
}

export function isValidIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) {
    return false;
  }
  return parsed.toISOString().startsWith(value);
}

export function validateMetadata(metadata) {
  const errors = [];
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return { valid: false, errors: ['metadata.json must be a JSON object.'] };
  }

  if (metadata.recordingDate !== undefined && metadata.recordingDate !== null) {
    if (!isValidIsoDate(metadata.recordingDate)) {
      errors.push(
        `Invalid recordingDate "${metadata.recordingDate}". Expected a real YYYY-MM-DD calendar date.`
      );
    }
  }

  if (metadata.videoId !== undefined && metadata.videoId !== null) {
    if (typeof metadata.videoId !== 'string' || metadata.videoId.trim().length === 0) {
      errors.push('metadata.videoId must be a non-empty string when provided.');
    }
  }

  if (metadata.tags !== undefined && metadata.tags !== null) {
    if (!Array.isArray(metadata.tags) || !metadata.tags.every((tag) => typeof tag === 'string')) {
      errors.push('metadata.tags must be an array of strings when provided.');
    }
  }

  return { valid: errors.length === 0, errors };
}

export function isMain(metaUrl) {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(metaUrl));
  } catch {
    return false;
  }
}
