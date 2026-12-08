import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['node_modules/', 'web/dist/', 'web/.astro/', 'test-results/', 'playwright-report/', 'kickoff/', '.studio/', '.data/'] },
  js.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: { ...globals.node } },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      eqeqeq: 'error',
      'prefer-const': 'error',
    },
  },
  {
    files: ['web/src/**/*.js'],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    // SQL must never be assembled from strings in the database layer:
    // every value goes through a ? placeholder.
    files: ['server/db/**/*.js'],
    rules: {
      'no-restricted-syntax': ['error',
        { selector: 'TemplateLiteral[expressions.length>0]', message: 'Use ? placeholders, not template strings, in database code.' },
        { selector: "BinaryExpression[operator='+'][left.type='Literal']", message: 'Use ? placeholders, not string concatenation, in database code.' },
      ],
    },
  },
];
