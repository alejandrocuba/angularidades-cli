import { Command } from 'commander';
import fs from 'fs';
import * as p from '@clack/prompts';
import pkg from '../package.json' with { type: 'json' };
import { colors, setLogLevel } from '../scripts/publisher/logger.js';
import { scaffoldEpisode } from '../scripts/publisher/scaffold.js';
import { publishEpisode } from '../scripts/publisher/index.js';
import {
  CliError,
  CancelledError,
  getEpisodesDir,
  resolveEpisodeDir,
  isMain
} from '../scripts/publisher/utils.js';

async function ensureEpisodeExists(episode) {
  if (!episode) return null;
  if (episode === 'latest') return 'latest';

  const episodesDir = getEpisodesDir();
  const { episodeNumber, episodeDir } = resolveEpisodeDir(episodesDir, episode);

  if (!fs.existsSync(episodeDir)) {
    p.intro(`${colors.cyan}${colors.bold}Angularidades CLI${colors.reset}`);
    p.log.warn(`Episode ${episodeNumber} does not exist.`);
    const confirmCreate = await p.confirm({
      message: `Would you like to start the creation flow for Episode ${episodeNumber}?`,
      initialValue: true
    });

    if (p.isCancel(confirmCreate) || !confirmCreate) {
      p.cancel('Operation cancelled.');
      throw new CancelledError();
    }

    await scaffoldEpisode(episodeNumber);
    throw new CancelledError();
  }
  return episodeNumber;
}

function levenshtein(a, b) {
  const matrix = [];
  for (let i = 0; i <= b.length; i++) matrix[i] = [i];
  for (let j = 0; j <= a.length; j++) matrix[0][j] = j;
  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      if (b.charAt(i - 1) === a.charAt(j - 1)) {
        matrix[i][j] = matrix[i - 1][j - 1];
      } else {
        matrix[i][j] = Math.min(
          matrix[i - 1][j - 1] + 1,
          Math.min(matrix[i][j - 1] + 1, matrix[i - 1][j] + 1)
        );
      }
    }
  }
  return matrix[b.length][a.length];
}

async function runScaffold(episode) {
  await scaffoldEpisode(episode);
}

async function runPublish(episode, options) {
  const resolvedEpisode = await ensureEpisodeExists(episode);
  await publishEpisode({
    episode: resolvedEpisode,
    dryRun: options.dryRun,
    doctor: options.doctor
  });
}

async function runDoctor(episode) {
  const resolvedEpisode = await ensureEpisodeExists(episode);
  await publishEpisode({
    episode: resolvedEpisode,
    doctor: true
  });
}

async function runInteractiveMenu(program) {
  p.intro(`${colors.cyan}${colors.bold}Angularidades CLI${colors.reset}`);

  console.log(program.helpInformation());

  const selected = await p.select({
    message: 'What would you like to do?',
    options: [
      { value: 'scaffold', label: 'Create New Episode' },
      { value: 'dry-run', label: 'Dry Run Publish' },
      { value: 'publish', label: 'Publish Episode' },
      { value: 'doctor', label: 'Doctor Check' }
    ]
  });

  if (p.isCancel(selected)) {
    p.cancel('Operation cancelled.');
    throw new CancelledError();
  }

  if (selected === 'scaffold') {
    await runScaffold(null);
  } else if (selected === 'doctor') {
    await runDoctor(null);
  } else if (selected === 'publish') {
    await runPublish(null, { dryRun: false });
  } else if (selected === 'dry-run') {
    await runPublish(null, { dryRun: true });
  }
}

function buildCompletionScript() {
  const defaultEpisodesDir = getEpisodesDir().replace(/'/g, `'\\''`);
  return `
#compdef _angularidades angularidades

_angularidades() {
  local -a commands
  commands=(
    'scaffold:Create new episode structure'
    'new:Alias for scaffold'
    'create:Alias for scaffold'
    'publish:Sync and upload episode to YouTube'
    'sync:Alias for publish'
    'doctor:Run diagnostic check'
    'check:Alias for doctor'
    'validate:Alias for doctor'
    'completion:Generate shell autocompletion script'
  )
  _arguments '1: :->command' '2: :->args'
  case $state in
    command)
      _describe -t commands 'angularidades commands' commands
      ;;
    args)
      case $line[1] in
        publish|sync|doctor|check|validate)
          local episodes_dir="\${ANGULARIDADES_EPISODES_DIR:-'${defaultEpisodesDir}'}"
          local -a episodes
          episodes=(\${episodes_dir}/<->(N/:t))
          episodes+=('latest')
          _describe -t episodes 'episode' episodes
          ;;
      esac
      ;;
  esac
}
`.trim();
}

async function main() {
  const program = new Command();

  program
    .name('angularidades')
    .description('CLI for the Angularidades podcast operations')
    .version(pkg.version)
    .usage('[command] [options]')
    .option('-v, --verbose', 'enable verbose logging')
    .option('-s, --silent', 'suppress all normal output');

  program.configureHelp({
    styleTitle: (str) => colors.bold + str + colors.reset,
    styleCommandText: (str) => colors.bold + colors.orange + str + colors.reset,
    styleSubcommandText: (str) => colors.orange + str + colors.reset,
    styleOptionText: (str) => colors.green + str + colors.reset,
    styleArgumentText: (str) => colors.blue + str + colors.reset,
    styleDescriptionText: (str) => colors.reset + str
  });

  program.hook('preAction', () => {
    const globalOpts = program.opts();
    setLogLevel({
      verbose: !!globalOpts.verbose,
      silent: !!globalOpts.silent
    });
  });

  program.on('command:*', (operands) => {
    const unknownCmd = operands[0];
    const availableCommands = [
      'scaffold',
      'new',
      'create',
      'publish',
      'sync',
      'doctor',
      'check',
      'validate',
      'completion'
    ];

    let closestCmd = null;
    let minDistance = Infinity;

    for (const cmd of availableCommands) {
      const dist = levenshtein(unknownCmd, cmd);
      if (dist < minDistance) {
        minDistance = dist;
        closestCmd = cmd;
      }
    }

    console.error(`\n${colors.red}error: unknown command '${unknownCmd}'${colors.reset}`);
    if (minDistance <= 2 && closestCmd) {
      console.error(
        `       Did you mean: ${colors.cyan}${colors.bold}${closestCmd}${colors.reset}?\n`
      );
    } else {
      console.error(`       See: ${colors.cyan}angularidades --help${colors.reset}\n`);
    }
    throw new CliError(`unknown command '${unknownCmd}'`, 1);
  });

  program
    .command('scaffold [episode]')
    .aliases(['new', 'create'])
    .description('Create new episode scaffolding directory structure and fetch initial captions')
    .action(async (episode) => {
      await runScaffold(episode);
    });

  program
    .command('publish [episode]')
    .alias('sync')
    .description('Sync and upload episode description, tags, metadata, and transcripts to YouTube')
    .option('-d, --dry-run', 'Preview payload and simulate publication offline or online')
    .action(async (episode, options) => {
      await runPublish(episode, { dryRun: !!options.dryRun });
    });

  program
    .command('doctor [episode]')
    .aliases(['check', 'validate'])
    .description('Run visual diagnostic checks on files, metadata, and YouTube API connectivity')
    .action(async (episode) => {
      await runDoctor(episode);
    });

  program
    .command('completion')
    .description('Generate shell autocompletion script for zsh')
    .action(() => {
      console.log(buildCompletionScript());
    });

  const args = process.argv;
  if (args.length === 2) {
    await runInteractiveMenu(program);
    return;
  }

  await program.parseAsync(args);
}

if (isMain(import.meta.url)) {
  main().catch((err) => {
    if (err instanceof CancelledError) {
      process.exit(0);
    }
    if (err instanceof CliError) {
      if (err.exitCode !== 0 && !err.message.startsWith('unknown command')) {
        console.error(`${colors.red}Error:${colors.reset} ${err.message}`);
      }
      process.exit(err.exitCode);
    }
    console.error('Error:', err);
    process.exit(1);
  });
}

export { main, buildCompletionScript };
