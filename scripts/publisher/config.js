import path from 'path';
import fs from 'fs';
import { colors } from './logger.js';
import dotenv from 'dotenv';
import * as clackPrompts from '@clack/prompts';
import {
  CliError,
  CancelledError,
  getEpisodesDir,
  listEpisodeFolders,
  resolveEpisodeDir
} from './utils.js';

dotenv.config({ quiet: true });

export function getCredentials() {
  return {
    CLIENT_ID: process.env.YOUTUBE_CLIENT_ID,
    CLIENT_SECRET: process.env.YOUTUBE_CLIENT_SECRET,
    REFRESH_TOKEN: process.env.YOUTUBE_REFRESH_TOKEN
  };
}

export async function resolveConfig(options = {}) {
  const p = options.prompts || clackPrompts;
  const isDryRun = !!options.dryRun;
  const isDoctor = !!options.doctor;

  const episodesDir = getEpisodesDir();

  if (!fs.existsSync(episodesDir)) {
    p.log.error('Episodes directory not found.');
    throw new CliError('Episodes directory not found.');
  }

  const episodeFolders = listEpisodeFolders(episodesDir, { order: 'desc' });

  if (episodeFolders.length === 0) {
    p.log.error('No episodes found in the episodes directory.');
    throw new CliError('No episodes found in the episodes directory.');
  }

  const latestEpisode = episodeFolders[0];
  let episodeInput = options.episode;

  if (episodeInput === 'latest') {
    episodeInput = latestEpisode;
  }

  if (!episodeInput) {
    const selected = await p.select({
      message: 'Select an episode to publish:',
      options: episodeFolders.map((folder) => {
        const isReady = fs.existsSync(path.join(episodesDir, folder, 'metadata.json'));
        const icon = isReady ? `${colors.green}✔${colors.reset}` : `${colors.red}✘${colors.reset}`;
        return {
          value: folder,
          label: `Episode ${folder} ${icon}`,
          hint: isReady ? 'ready' : 'missing files'
        };
      })
    });

    if (p.isCancel(selected)) {
      p.cancel('Operation cancelled.');
      throw new CancelledError();
    }

    episodeInput = selected;
  }

  const { episodeNumber, episodeDir } = resolveEpisodeDir(episodesDir, episodeInput);

  // Protection layer for previous episodes
  if (parseInt(episodeNumber, 10) < parseInt(latestEpisode, 10) && !isDryRun && !isDoctor) {
    p.log.warn(`${colors.yellow}Warning: You are about to modify an older episode.${colors.reset}`);
    const confirm = await p.confirm({
      message: `Episode ${episodeNumber} is NOT the latest one (Latest is ${latestEpisode}). Continue?`,
      initialValue: false
    });

    if (p.isCancel(confirm) || !confirm) {
      p.cancel('Operation aborted to protect previous episode.');
      throw new CancelledError('Operation aborted to protect previous episode.');
    }
  }

  return {
    isDryRun,
    isDoctor,
    episodeDir,
    credentials: getCredentials()
  };
}
