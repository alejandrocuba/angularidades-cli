import { runAuthHelper } from '../auth-helper.js';
import * as clackPrompts from '@clack/prompts';
import { resolveConfig } from './config.js';
import { colors, log, logDoctor, printHeader, logAuthHelpNote, isOAuthError } from './logger.js';
import { getEpisodeData, getLocalTranscripts } from './file-manager.js';
import * as defaultYoutubeApi from './youtube-api.js';
import { CliError, CancelledError, isValidIsoDate, isMain } from './utils.js';

async function publishEpisode(options = {}) {
  const youtubeApi = options.youtubeApi || defaultYoutubeApi;
  const p = options.prompts || clackPrompts;
  const isDoctor = !!options.doctor;
  const isDryRun = !!options.dryRun;

  let modeTitle = 'Angularidades: YouTube Publisher';
  if (isDoctor) modeTitle += ' Doctor';
  else if (isDryRun) modeTitle += ' Dry Run';

  printHeader(modeTitle);

  const config = await resolveConfig(options);
  const { episodeDir, credentials } = config;

  log.debug('Loaded Config:', { episodeDir, isDryRun, isDoctor });
  log.debug('YouTube Credentials:', {
    clientId: !!credentials.CLIENT_ID,
    clientSecret: !!credentials.CLIENT_SECRET,
    refreshToken: !!credentials.REFRESH_TOKEN
  });

  const { metadata, videoId, titleEs, titleEn, descriptionEs, descriptionEn, tags } =
    await getEpisodeData(episodeDir, logDoctor, isDoctor);

  const hasFullAuth = !!(
    credentials.CLIENT_ID &&
    credentials.CLIENT_SECRET &&
    credentials.REFRESH_TOKEN
  );

  if (isDoctor) {
    logDoctor(hasFullAuth, 'YouTube OAuth2 credentials in environment');
    logDoctor(!!titleEs, 'youtube_title_es.txt', true);
    logDoctor(!!descriptionEs, 'youtube_description_es.md', true);
    logDoctor(tags.length > 0, 'youtube_tags.txt or metadata tags', true);
  }

  const transcripts = getLocalTranscripts(episodeDir);

  if (!hasFullAuth) {
    if (isDryRun || isDoctor) {
      if (!isDoctor)
        log.warn('Warning: Running offline dry-run because OAuth credentials are missing.');
      if (isDryRun && !isDoctor) {
        log.info(`${colors.cyan}${colors.bold}--- DRY RUN PAYLOAD (Offline) ---${colors.reset}`);
        log.info('Video ID:', videoId);
        log.info('Tags:', tags);
        log.info('Recording Date:', metadata.recordingDate);
        log.info('Description (ES):\n', descriptionEs);
        log.info('Description (EN):\n', descriptionEn);
        log.info(`${colors.cyan}${colors.bold}---------------------------------${colors.reset}\n`);

        transcripts.forEach((lang) => {
          if (lang.exists) {
            log.info(
              `${colors.cyan}↳${colors.reset} [DRY RUN] Would upload transcript: ${lang.file} for language: ${lang.code}`
            );
          }
        });
        log.info(`\n${colors.bold}✨ Offline dry run complete.${colors.reset}\n`);
      }
      return;
    }
    log.error('Error: Missing YouTube OAuth2 credentials in environment variables.');
    logAuthHelpNote(p);
    throw new CliError('Missing YouTube OAuth2 credentials in environment variables.');
  }

  const youtube = youtubeApi.initYouTube(credentials);

  try {
    const video = await youtubeApi.fetchVideoDetails(youtube, videoId, isDoctor);
    const snippet = video.snippet;

    await youtubeApi.downloadExistingCaptions(youtube, videoId, episodeDir, isDoctor, isDryRun);

    if (isDoctor) {
      log.info(`\n${colors.bold}✨ Doctor check complete.${colors.reset}\n`);
      return;
    }

    snippet.defaultLanguage = 'es';
    snippet.defaultAudioLanguage = 'es';
    snippet.title = titleEs || snippet.title;
    snippet.description = descriptionEs || snippet.description;
    snippet.tags = tags;

    const updatePayload = {
      id: videoId,
      snippet: snippet,
      localizations: video.localizations || {}
    };

    if (descriptionEn || titleEn) {
      updatePayload.localizations['en'] = {
        title: titleEn || updatePayload.localizations['en']?.title || snippet.title,
        description:
          descriptionEn || updatePayload.localizations['en']?.description || snippet.description
      };
    }

    if (metadata.recordingDate) {
      if (!isValidIsoDate(metadata.recordingDate)) {
        throw new CliError(
          `Invalid recordingDate "${metadata.recordingDate}" in metadata.json. Expected YYYY-MM-DD.`
        );
      }
      updatePayload.recordingDetails = {
        recordingDate: new Date(`${metadata.recordingDate}T00:00:00.000Z`).toISOString()
      };
    }

    if (isDryRun) {
      log.info(
        `${colors.cyan}${colors.bold}--- DRY RUN PAYLOAD (Authenticated) ---${colors.reset}`
      );
      log.info(JSON.stringify(updatePayload, null, 2));
      log.info(
        `${colors.cyan}${colors.bold}---------------------------------------${colors.reset}\n`
      );
      log.info(
        `${colors.green}✔${colors.reset} Dry run complete. No changes were pushed to YouTube.`
      );

      transcripts.forEach((lang) => {
        if (lang.exists) {
          log.info(
            `${colors.cyan}↳${colors.reset} [DRY RUN] Would upload transcript: ${lang.file} for language: ${lang.code}`
          );
        }
      });
      log.info(`\n${colors.bold}✨ Dry run complete.${colors.reset}\n`);
      return;
    }

    await youtubeApi.updateVideo(youtube, videoId, updatePayload);
    const captionResults = (await youtubeApi.uploadCaptions(youtube, videoId, transcripts)) || [];
    const failedCaptions = captionResults.filter((r) => !r.ok);

    if (failedCaptions.length > 0) {
      const summary = failedCaptions.map((f) => `${f.name}: ${f.error}`).join('; ');
      throw new CliError(`Video updated, but caption upload failed (${summary}).`);
    }

    log.info(`\n${colors.bold}✨ Publishing complete.${colors.reset}\n`);
  } catch (error) {
    if (error instanceof CliError) {
      throw error;
    }
    const isAuthErr = isOAuthError(error);
    if (isDoctor) {
      logDoctor(false, `YouTube API check failed: ${error.message}`);
      if (isAuthErr) {
        logAuthHelpNote(p);
        const confirmAuth = await p.confirm({
          message:
            'YouTube API check failed due to an authentication error. Would you like to run the auth helper to retrieve a new token?',
          initialValue: true
        });

        if (confirmAuth && !p.isCancel(confirmAuth)) {
          log.info('');
          await runAuthHelper(p);
          return;
        }
        p.cancel(
          `Operation cancelled. Please run the auth helper script later to retrieve a new token:\n   ${colors.cyan}${colors.bold}node scripts/auth-helper.js${colors.reset}`
        );
        throw new CancelledError();
      }
    } else {
      log.error('Error updating YouTube video:', error.message);
      if (isAuthErr) {
        logAuthHelpNote(p);
      }
    }
    throw new CliError(error.message);
  }
}

if (isMain(import.meta.url)) {
  publishEpisode().catch((err) => {
    if (err instanceof CancelledError) process.exit(0);
    if (err instanceof CliError) process.exit(err.exitCode);
    console.error('Error:', err);
    process.exit(1);
  });
}

export { publishEpisode };
