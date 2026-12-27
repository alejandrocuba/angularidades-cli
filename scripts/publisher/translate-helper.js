import fs from 'fs';
import path from 'path';
import {
  CliError,
  getEpisodesDir,
  listEpisodeFolders,
  resolveEpisodeDir,
  isMain
} from './utils.js';

const VALID_COMMANDS = ['dump', 'build', 'validate'];
const VALID_LANGS = ['es', 'en'];

function parseCliArgs(argv) {
  const [command, second, third] = argv;
  if (!command || !VALID_COMMANDS.includes(command)) {
    throw new CliError(
      'Usage: node scripts/publisher/translate-helper.js <dump|build|validate> [es|en] [episodeNumber]'
    );
  }

  let lang = 'es';
  let episodeArg = null;

  if (second !== undefined) {
    if (VALID_LANGS.includes(second)) {
      lang = second;
      episodeArg = third ?? null;
    } else if (/^\d+$/.test(second) || second === 'latest') {
      episodeArg = second;
    } else {
      throw new CliError(
        `Invalid argument "${second}". Expected language (${VALID_LANGS.join('|')}) or episode number.`
      );
    }
  }

  if (third !== undefined && episodeArg !== third) {
    throw new CliError(`Unexpected extra argument "${third}".`);
  }

  return { command, lang, episodeArg };
}

function findSourceCaptionsPath(episodeDir) {
  const candidates = [
    path.join(episodeDir, '1_recording/youtube_captions.sbv'),
    path.join(episodeDir, '1_recording/captions.sbv')
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

function loadCorrectedChunks(publisherDir, lang) {
  if (!fs.existsSync(publisherDir)) {
    throw new CliError(`2_publisher/ directory not found in ${path.dirname(publisherDir)}`);
  }

  const prefix = lang === 'en' ? 'trans-' : 'es-chunk-';
  const transFiles = fs
    .readdirSync(publisherDir)
    .filter((f) => f.startsWith(prefix) && f.endsWith('.json'))
    .sort((a, b) => {
      const aMatch = a.match(/-(\d+)-\d+\.json$/);
      const bMatch = b.match(/-(\d+)-\d+\.json$/);
      const aStart = aMatch ? parseInt(aMatch[1], 10) : 0;
      const bStart = bMatch ? parseInt(bMatch[1], 10) : 0;
      return aStart - bStart;
    });

  if (transFiles.length === 0) {
    throw new CliError(
      `No ${prefix}*.json files found in ${publisherDir}. Save corrected chunks (e.g. es-chunk-0-99.json or trans-0-99.json) in 2_publisher/.`
    );
  }

  let translations = [];
  const chunkOffsets = [];
  let currentOffset = 0;

  for (const file of transFiles) {
    const filePath = path.join(publisherDir, file);
    let content;
    try {
      content = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch (e) {
      throw new CliError(`Error parsing JSON in file ${file}: ${e.message}`);
    }

    if (!Array.isArray(content)) {
      throw new CliError(`File ${file} does not contain a JSON array.`);
    }

    const rangeMatch = file.match(/(?:trans|es-chunk)-(\d+)-(\d+)\.json$/);
    if (rangeMatch) {
      const start = parseInt(rangeMatch[1], 10);
      const end = parseInt(rangeMatch[2], 10);
      const expectedLen = end - start + 1;
      if (content.length !== expectedLen) {
        throw new CliError(
          `Error in ${file}: Expected ${expectedLen} elements (indices ${start} to ${end}), but found ${content.length}.`
        );
      }
    }

    chunkOffsets.push({ file, offset: currentOffset, length: content.length });
    translations = translations.concat(content);
    currentOffset += content.length;
  }

  return { prefix, translations, chunkOffsets };
}

async function runTranslateHelper(command, lang = 'es', episodeArg = null) {
  if (!command || !VALID_COMMANDS.includes(command)) {
    throw new CliError(
      'Usage: node scripts/publisher/translate-helper.js <dump|build|validate> [es|en] [episodeNumber]'
    );
  }

  if (!VALID_LANGS.includes(lang)) {
    throw new CliError(`Invalid language "${lang}". Expected one of: ${VALID_LANGS.join(', ')}.`);
  }

  const episodesDir = getEpisodesDir();
  let targetArg = episodeArg;

  if (!targetArg || targetArg === 'latest') {
    const folders = listEpisodeFolders(episodesDir, { order: 'desc' });
    if (folders.length === 0) {
      throw new CliError('No episode folders found.');
    }
    targetArg = folders[0];
  }

  const { episodeNumber, episodeDir } = resolveEpisodeDir(episodesDir, targetArg);
  console.log(`Targeting Episode: ${episodeNumber} (${episodeDir}) [Language: ${lang}]`);

  const srtPath = findSourceCaptionsPath(episodeDir);
  if (!srtPath) {
    throw new CliError(
      `youtube_captions.sbv or captions.sbv not found in ${path.join(episodeDir, '1_recording')}`
    );
  }

  const data = fs.readFileSync(srtPath, 'utf8');
  const blocks = data.split('\n\n').filter((b) => b.trim().length > 0);
  const totalBlocks = blocks.length;

  if (command === 'dump') {
    const parsed = blocks.map((block, index) => {
      const lines = block.split('\n');
      const timestamp = lines[0];
      const text = lines.slice(1).join('\n').trim();
      return { index, timestamp, text };
    });

    const blocksJsonPath = path.join(episodeDir, '1_recording/blocks.json');
    fs.writeFileSync(blocksJsonPath, JSON.stringify(parsed, null, 2));
    console.log(`Dumped ${parsed.length} blocks to 1_recording/blocks.json`);

    const chunkSize = 100;
    for (let i = 0; i < parsed.length; i += chunkSize) {
      const chunk = parsed.slice(i, i + chunkSize).map((b) => b.text);
      const start = i;
      const end = Math.min(i + chunkSize - 1, parsed.length - 1);
      const chunkPath = path.join(episodeDir, `1_recording/chunk-${start}-${end}.json`);
      fs.writeFileSync(chunkPath, JSON.stringify(chunk, null, 2));
      console.log(`Saved source chunk for correction: 1_recording/chunk-${start}-${end}.json`);
    }
    return;
  }

  const publisherDir = path.join(episodeDir, '2_publisher');
  const { prefix, translations, chunkOffsets } = loadCorrectedChunks(publisherDir, lang);

  if (command === 'build') {
    chunkOffsets.forEach((c) => {
      console.log(`Loaded ${c.length} blocks from ${c.file}`);
    });
    console.log(`Total blocks loaded: ${translations.length}`);
    console.log(`Original blocks in source captions: ${totalBlocks}`);

    if (translations.length !== totalBlocks) {
      throw new CliError(
        `Mismatch! Original has ${totalBlocks} blocks, but found ${translations.length} translations. Run: node scripts/publisher/translate-helper.js validate ${lang} ${episodeNumber}`
      );
    }

    let sbvContent = '';
    for (let i = 0; i < totalBlocks; i++) {
      const lines = blocks[i].split('\n');
      const timestamp = lines[0];
      sbvContent += `${timestamp}\n${translations[i]}\n\n`;
    }
    sbvContent = sbvContent.trim() + '\n';

    const outputPath = path.join(publisherDir, `youtube_captions_${lang}.sbv`);
    fs.writeFileSync(outputPath, sbvContent);
    console.log(
      `Successfully compiled and wrote ${outputPath} with ${translations.length} blocks!`
    );
    return;
  }

  // validate
  console.log(`--- Chunk Coverage [Prefix: ${prefix}] ---`);
  chunkOffsets.forEach((c) => {
    console.log(
      `- ${c.file}: starts at index ${c.offset}, contains ${c.length} blocks (indices ${c.offset} to ${c.offset + c.length - 1})`
    );
  });
  console.log(`Total blocks loaded: ${translations.length}`);
  console.log(`Original blocks count: ${totalBlocks}`);

  if (translations.length === totalBlocks) {
    console.log('Perfect match! All block counts align.');
    return;
  }

  console.log('\n--- Diagnostic Check (Divergence / Sample Mismatches) ---');
  const maxLen = Math.max(totalBlocks, translations.length);
  for (let i = 0; i < maxLen; i++) {
    const origBlock = blocks[i];
    let origText = 'N/A';
    if (origBlock) {
      const lines = origBlock.split('\n');
      origText = lines.slice(1).join(' ').replace(/\s+/g, ' ').trim();
    }
    const transText = String(translations[i] ?? 'N/A');

    console.log(
      `${i.toString().padStart(3)}: [ORIGINAL] "${origText.substring(0, 45)}..." => [CORRECTED] "${transText.replace(/\n/g, ' ').substring(0, 45)}..."`
    );
  }
  throw new CliError(
    `Block count mismatch: expected ${totalBlocks}, found ${translations.length}.`
  );
}

if (isMain(import.meta.url)) {
  try {
    const { command, lang, episodeArg } = parseCliArgs(process.argv.slice(2));
    runTranslateHelper(command, lang, episodeArg).catch((err) => {
      console.error(`Error: ${err.message}`);
      process.exit(err instanceof CliError ? err.exitCode : 1);
    });
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(err instanceof CliError ? err.exitCode : 1);
  }
}

export { runTranslateHelper, parseCliArgs, loadCorrectedChunks };
