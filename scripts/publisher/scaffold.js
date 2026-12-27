import fs from 'fs';
import path from 'path';
import * as p from '@clack/prompts';
import { colors, printHeader, logAuthHelpNote, isOAuthError } from './logger.js';
import { getCredentials } from './config.js';
import { extractVideoId } from './file-manager.js';
import { initYouTube, downloadExistingCaptions } from './youtube-api.js';
import {
  CancelledError,
  getEpisodesDir,
  listEpisodeFolders,
  resolveEpisodeDir,
  isValidIsoDate
} from './utils.js';

const green = (s) => `${colors.green}${s}${colors.reset}`;
const blue = (s) => `${colors.blue}${s}${colors.reset}`;

const symbols = {
  S_STEP_ACTIVE: green('◇'),
  S_STEP_SUBMIT: green('◆'),
  S_SUCCESS: green('◆'),
  S_INFO: blue('●'),
  S_BAR: green('│'),
  S_BAR_START: green('┌'),
  S_BAR_END: green('└')
};

async function scaffoldEpisode(predefinedEpisodeNumber, options = {}) {
  const prompts = options.prompts || p;
  const youtubeApi = options.youtubeApi || { initYouTube, downloadExistingCaptions };
  const credentials = options.credentials || getCredentials();

  printHeader('Angularidades: Create New Episode Scaffolding');

  const episodesDir = getEpisodesDir();
  fs.mkdirSync(episodesDir, { recursive: true });
  const folders = listEpisodeFolders(episodesDir, { order: 'asc' }).map((f) => parseInt(f, 10));

  const lastEpisode = folders.length > 0 ? folders[folders.length - 1] : 0;
  const nextEpisodeProposed = (lastEpisode + 1).toString().padStart(4, '0');

  let episodeInput = predefinedEpisodeNumber;

  if (!episodeInput) {
    const episodeNumberInput = await prompts.text({
      message: 'Enter the episode number:',
      placeholder: nextEpisodeProposed.replace(/^0+/, ''),
      initialValue: nextEpisodeProposed.replace(/^0+/, ''),
      validate(value) {
        if (!value || !/^\d+$/.test(value)) return 'Please enter a valid number.';
        const num = parseInt(value, 10);
        const paddedValue = value.toString().padStart(4, '0');
        if (folders.includes(num)) return `Episode ${paddedValue} already exists.`;
        if (num <= lastEpisode)
          return `Episode ${paddedValue} is lower than the latest episode (${lastEpisode.toString().padStart(4, '0')}). Going back is not allowed.`;
      }
    });

    if (prompts.isCancel(episodeNumberInput)) {
      prompts.cancel('Operation cancelled.');
      throw new CancelledError();
    }

    const num = parseInt(episodeNumberInput, 10);
    episodeInput = num;

    if (num > lastEpisode + 1) {
      const confirmGap = await prompts.confirm({
        message: `${colors.yellow}⚠ Warning: Episode ${num} creates a gap (Last episode was ${lastEpisode}). Is this intentional?${colors.reset}`,
        initialValue: false
      });

      if (!confirmGap || prompts.isCancel(confirmGap)) {
        prompts.cancel('Operation cancelled. Please use the next sequential number.');
        throw new CancelledError();
      }
    }
  }

  const { episodeNumber, episodeDir: newEpisodeDir } = resolveEpisodeDir(episodesDir, episodeInput);

  const titleTopic = await prompts.text({
    message: 'Enter the episode topic (for the title):',
    placeholder: 'Episode topic',
    validate(value) {
      if (!value || value.trim().length < 5) return 'Topic is too short.';
    }
  });

  if (prompts.isCancel(titleTopic)) {
    prompts.cancel('Operation cancelled.');
    throw new CancelledError();
  }

  const guests = [];
  const currentGuest = await prompts.text({
    message: 'If there are guests, enter the first guest name:',
    placeholder: 'Guest name',
    validate(value) {
      if (value && value.trim().length < 2) return 'Guest name is too short.';
    }
  });

  if (prompts.isCancel(currentGuest)) {
    prompts.cancel('Operation cancelled.');
    throw new CancelledError();
  }

  if (currentGuest && currentGuest.trim() !== '') {
    guests.push(currentGuest.trim());

    while (true) {
      const nextGuest = await prompts.text({
        message: 'Enter another guest name (or press Enter to finish):',
        placeholder: 'Next guest...'
      });

      if (prompts.isCancel(nextGuest)) break;
      if (!nextGuest || nextGuest.trim() === '') break;
      guests.push(nextGuest.trim());
    }
  }

  const isVideoUploaded = await prompts.confirm({
    message: 'Is the YouTube video already uploaded/recorded?',
    initialValue: true
  });

  if (prompts.isCancel(isVideoUploaded)) {
    prompts.cancel('Operation cancelled.');
    throw new CancelledError();
  }

  let videoId = null;

  if (isVideoUploaded) {
    const youtubeUrl = await prompts.text({
      message: 'Enter the YouTube Video URL:',
      placeholder: 'https://www.youtube.com/watch?v=...',
      validate(value) {
        if (!value) return 'URL is required.';
        if (!extractVideoId(value)) return 'Invalid YouTube URL.';
      }
    });

    if (prompts.isCancel(youtubeUrl)) {
      prompts.cancel('Operation cancelled.');
      throw new CancelledError();
    }

    videoId = extractVideoId(youtubeUrl);
  }

  const today = new Date().toISOString().split('T')[0];
  const recordingDate = await prompts.text({
    message: 'Enter the recording date:',
    placeholder: today,
    initialValue: today,
    validate(value) {
      if (!isValidIsoDate(value)) {
        return 'Please enter a valid calendar date in YYYY-MM-DD format.';
      }
    }
  });

  if (prompts.isCancel(recordingDate)) {
    prompts.cancel('Operation cancelled.');
    throw new CancelledError();
  }

  const s = prompts.spinner();
  s.start('Generating directories and files...');

  const subDirs = ['0_planner', '1_recording', '2_publisher'];

  fs.mkdirSync(newEpisodeDir, { recursive: true });
  subDirs.forEach((dir) => fs.mkdirSync(path.join(newEpisodeDir, dir), { recursive: true }));
  s.stop('Directories and metadata ready', symbols.S_SUCCESS);

  const displayNum = parseInt(episodeNumber, 10);
  const titleEs =
    guests.length > 0
      ? `${titleTopic} con ${guests.join(', ')} - Angularidades #${displayNum}`
      : `${titleTopic} - Angularidades #${displayNum}`;

  const metadata = { recordingDate };
  if (videoId) {
    metadata.videoId = videoId;
  }
  fs.writeFileSync(
    path.join(newEpisodeDir, 'metadata.json'),
    JSON.stringify(metadata, null, 2) + '\n'
  );
  fs.writeFileSync(path.join(newEpisodeDir, '2_publisher', 'youtube_title_es.txt'), titleEs);

  console.log('');

  if (isVideoUploaded) {
    s.start(`${colors.cyan}Connecting to YouTube to fetch recording data...${colors.reset}`);

    try {
      const hasFullAuth = !!(
        credentials.CLIENT_ID &&
        credentials.CLIENT_SECRET &&
        credentials.REFRESH_TOKEN
      );

      if (hasFullAuth) {
        const youtube = youtubeApi.initYouTube(credentials);
        s.message('Downloading captions from YouTube...');
        await youtubeApi.downloadExistingCaptions(youtube, videoId, newEpisodeDir, false, false);
        s.stop('YouTube download finished', symbols.S_SUCCESS);
        prompts.log.success('Scaffolding created and YouTube captions downloaded.');
      } else {
        s.stop('YouTube skipped');
        prompts.log.warn(
          'Scaffolding created, but YouTube captions skipped (Missing OAuth credentials).'
        );
        logAuthHelpNote(prompts);
      }
    } catch (error) {
      s.stop('YouTube error');
      prompts.log.error(`Scaffolding created, but failed to fetch captions: ${error.message}`);
      if (isOAuthError(error)) {
        logAuthHelpNote(prompts);
      }
    }
  } else {
    prompts.log.success('Scaffolding created for planning phase.');
  }

  console.log('');

  if (isVideoUploaded) {
    prompts.log.info(`${colors.bold}Ready for Processing${colors.reset}`);
    prompts.note(
      `Next steps:\n` +
        `1. ${colors.bold}AI Processing${colors.reset}: Instruct the @publisher AI Agent to process the episode.\n` +
        `2. ${colors.bold}Diagnostics${colors.reset}: Run 'angularidades doctor ${episodeNumber}' to check everything.\n` +
        `3. ${colors.bold}Dry Run${colors.reset}: Run 'angularidades publish ${episodeNumber} --dry-run' to preview the payload.\n` +
        `4. ${colors.bold}Publishing${colors.reset}: Run 'angularidades publish ${episodeNumber}' to publish.`,
      ''
    );
  } else {
    prompts.log.info(`${colors.bold}Ready for Planning${colors.reset}`);
    prompts.note(
      `Next steps:\n` +
        `1. ${colors.bold}Planning${colors.reset}: Instruct the @planner AI Agent to help you plan the episode questions and structure.\n` +
        `2. ${colors.bold}Recording${colors.reset}: Record the episode following the plan.\n` +
        `3. ${colors.bold}Uploading${colors.reset}: Upload the episode to YouTube.\n` +
        `4. ${colors.bold}Update metadata${colors.reset}: Re-run tooling later or manually update metadata.json with the 'videoId'.`,
      ''
    );
  }

  prompts.outro(`${colors.green}Disfruta el proceso!${colors.reset}`);
  return { episodeNumber, episodeDir: newEpisodeDir, metadata };
}

export { scaffoldEpisode };
