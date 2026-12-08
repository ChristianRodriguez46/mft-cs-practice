/**
 * Runs the verification programs in data/verify/ and checks that each one
 * prints the text of its question's correct option.
 *
 * File names are <question-id>.<ext> with ext py, c, cpp, js or java.
 * Pseudocode questions are verified through a .py translation. When the
 * option is formatted differently from the program output, the first line
 * may be a comment "expect: <text>" (# for Python, // for the others), and
 * that text is compared instead.
 *
 * Usage: node scripts/verify-bank/run.js [question-id ...]
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { QUESTION_ID } from '../../server/contracts.js';

const DEFAULT_VERIFY_DIR = fileURLToPath(new URL('../../data/verify/', import.meta.url));
const DEFAULT_BANK_PATH = fileURLToPath(new URL('../../data/seed/question-bank.json', import.meta.url));
const RUN_TIMEOUT_MS = 10_000;
const COMPILE_TIMEOUT_MS = 60_000;
const SANITIZER_FLAGS = ['-Wall', '-Wextra', '-Werror', '-fsanitize=address,undefined', '-fno-sanitize-recover=all', '-g'];

/**
 * @typedef {object} Toolchain
 * @property {string} label
 * @property {string} commentPrefix
 * @property {string[]} needs                  Commands that must be on PATH.
 * @property {(source: string, workDir: string) => { compile?: string[], run: string[] }} commands
 */

/** @type {Record<string, Toolchain>} */
export const TOOLCHAINS = {
  '.py': {
    label: 'python',
    commentPrefix: '#',
    needs: ['python3'],
    commands: (source) => ({ run: ['python3', '-I', source] }),
  },
  '.js': {
    label: 'javascript',
    commentPrefix: '//',
    needs: [process.execPath],
    commands: (source) => ({ run: [process.execPath, source] }),
  },
  '.c': {
    label: 'c',
    commentPrefix: '//',
    needs: ['gcc'],
    commands: (source, workDir) => ({
      compile: ['gcc', '-std=c17', ...SANITIZER_FLAGS, '-o', join(workDir, 'program'), source],
      run: [join(workDir, 'program')],
    }),
  },
  '.cpp': {
    label: 'cpp',
    commentPrefix: '//',
    needs: ['g++'],
    commands: (source, workDir) => ({
      compile: ['g++', '-std=c++17', ...SANITIZER_FLAGS, '-o', join(workDir, 'program'), source],
      run: [join(workDir, 'program')],
    }),
  },
  '.java': {
    label: 'java',
    commentPrefix: '//',
    needs: ['javac', 'java'],
    commands: (source, workDir) => ({
      compile: ['javac', '-d', workDir, source],
      run: ['java', '-cp', workDir, 'Main'],
    }),
  },
};

/**
 * @param {string} command
 * @returns {boolean}
 */
function isOnPath(command) {
  if (command.includes('/')) return true;
  const probe = spawnSync('sh', ['-c', 'command -v "$1"', 'sh', command], { encoding: 'utf8' });
  return probe.status === 0 && probe.stdout.trim().length > 0;
}

/**
 * Reads an "expect: ..." first-line comment, if present.
 * @param {string} sourceText
 * @param {string} commentPrefix
 * @returns {string | null}
 */
export function readExpectComment(sourceText, commentPrefix) {
  const firstLine = sourceText.split(/\r?\n/, 1)[0].trim();
  if (!firstLine.startsWith(commentPrefix)) return null;
  const match = /^expect:\s?(.*)$/.exec(firstLine.slice(commentPrefix.length).trim());
  return match ? match[1].trim() : null;
}

/**
 * Normalizes program output for comparison: CRLF to LF, trailing spaces on
 * each line removed, surrounding blank lines trimmed.
 * @param {string} text
 */
export function normalizeOutput(text) {
  return text.replace(/\r\n/g, '\n').split('\n').map((line) => line.trimEnd()).join('\n').trim();
}

/**
 * @typedef {object} VerifyResult
 * @property {string} file
 * @property {string} id
 * @property {'pass' | 'fail' | 'skip'} status
 * @property {string} detail
 */

/**
 * Verifies one program file against the bank.
 * @param {string} filePath
 * @param {Map<string, Record<string, any>>} questionsById
 * @returns {VerifyResult}
 */
export function verifyFile(filePath, questionsById) {
  const file = basename(filePath);
  const ext = extname(file);
  const id = basename(file, ext);
  /** @param {'pass' | 'fail' | 'skip'} status @param {string} detail */
  const result = (status, detail) => ({ file, id, status, detail });

  const toolchain = TOOLCHAINS[ext];
  if (!toolchain) return result('fail', `unsupported extension "${ext}" (use .py, .c, .cpp, .js or .java)`);
  if (!QUESTION_ID.test(id)) return result('fail', 'file name is not a question id');
  const question = questionsById.get(id);
  if (!question) return result('fail', 'no question with this id in the bank');
  if (question.code_lang === 'pseudocode' && ext !== '.py') return result('fail', 'pseudocode questions are verified through a .py translation');

  const missing = toolchain.needs.filter((command) => !isOnPath(command));
  if (missing.length) return result('skip', `toolchain missing: ${missing.join(', ')} not found`);

  const sourceText = readFileSync(filePath, 'utf8');
  const correct = question.options.find((/** @type {any} */ o) => o.correct);
  const expectComment = readExpectComment(sourceText, toolchain.commentPrefix);
  const expected = normalizeOutput(expectComment ?? String(correct?.text ?? ''));

  const workDir = mkdtempSync(join(tmpdir(), 'mft-verify-'));
  try {
    const { compile, run } = toolchain.commands(filePath, workDir);
    if (compile) {
      const built = spawnSync(compile[0], compile.slice(1), { encoding: 'utf8', timeout: COMPILE_TIMEOUT_MS });
      if (built.status !== 0) return result('fail', `compile failed:\n${(built.stderr || built.error?.message || '').trim()}`);
    }
    const ran = spawnSync(run[0], run.slice(1), {
      encoding: 'utf8',
      timeout: RUN_TIMEOUT_MS,
      cwd: workDir,
      env: { ...process.env, ASAN_OPTIONS: 'detect_leaks=1:abort_on_error=0', UBSAN_OPTIONS: 'halt_on_error=1:print_stacktrace=1' },
    });
    if (ran.error) return result('fail', `could not run: ${ran.error.message}`);
    if (ran.status !== 0) return result('fail', `exit code ${ran.status}:\n${ran.stderr.trim()}`);
    if (ran.stderr.trim()) return result('fail', `wrote to stderr:\n${ran.stderr.trim()}`);
    const actual = normalizeOutput(ran.stdout);
    const source = expectComment === null ? 'correct option' : 'expect comment';
    const via = question.code_lang === 'pseudocode' ? ' (pseudocode via python)' : '';
    if (actual !== expected) return result('fail', `printed "${actual}" but the ${source} is "${expected}"`);
    return result('pass', `${toolchain.label}${via}: "${actual}" matches the ${source}`);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

/**
 * Verifies every program in the directory (or only the given ids).
 * @param {{ verifyDir?: string, bankPath?: string, onlyIds?: string[] }} [options]
 * @returns {VerifyResult[]}
 */
export function verifyAll(options = {}) {
  const verifyDir = options.verifyDir ?? DEFAULT_VERIFY_DIR;
  const bank = JSON.parse(readFileSync(options.bankPath ?? DEFAULT_BANK_PATH, 'utf8'));
  const questionsById = new Map(bank.questions.map((/** @type {any} */ q) => [q.id, q]));
  const files = readdirSync(verifyDir)
    .filter((name) => !name.startsWith('.') && name !== 'README.md')
    .filter((name) => !options.onlyIds?.length || options.onlyIds.includes(basename(name, extname(name))))
    .sort();
  return files.map((name) => verifyFile(join(verifyDir, name), questionsById));
}

/**
 * Command-line entry point.
 * @param {string[]} argv
 */
function main(argv) {
  const results = verifyAll({ onlyIds: argv });
  if (results.length === 0) {
    console.error('bank:verify found no verification programs to run.');
    process.exit(1);
  }
  for (const r of results) {
    const tag = { pass: 'PASS', fail: 'FAIL', skip: 'SKIP' }[r.status];
    console.log(`${tag} ${r.file}: ${r.detail}`);
  }
  const failed = results.filter((r) => r.status === 'fail').length;
  const skipped = results.filter((r) => r.status === 'skip').length;
  console.log(`bank:verify: ${results.length - failed - skipped} passed, ${failed} failed, ${skipped} skipped.`);
  if (failed) process.exit(1);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2));
}
