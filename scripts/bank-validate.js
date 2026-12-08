// Placeholder until the bank slice lands: checks that the seed files parse.
// The bank slice replaces this with the full schema v2 validator.
import { readFileSync } from 'node:fs';

const bank = JSON.parse(readFileSync('data/seed/question-bank.json', 'utf8'));
const figures = JSON.parse(readFileSync('data/seed/figures.json', 'utf8'));
if (!Array.isArray(bank.questions) || bank.questions.length !== bank.count) {
  console.error('question-bank.json: count does not match the questions list');
  process.exit(1);
}
console.log(`Bank parses: ${bank.questions.length} questions, ${Object.keys(figures).length} figures (full validation comes with the bank slice).`);
