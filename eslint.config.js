import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['node_modules/**', '_site/**'] },
  js.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'module', globals: { ...globals.browser } },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none' }],
      eqeqeq: ['error', 'smart'],
      'no-implied-eval': 'error',
      'no-new-func': 'error',
    },
  },
  { files: ['worker/**/*.js'], languageOptions: { globals: { ...globals.serviceworker, ...globals.node } } },
  { files: ['tests/**/*.js', 'worker/test/**/*.js', 'eslint.config.js'], languageOptions: { globals: { ...globals.node } } },
  { files: ['sw.js'], languageOptions: { globals: { ...globals.serviceworker } } },
  { files: ['**/*.mjs'], languageOptions: { ecmaVersion: 2023, sourceType: 'module', globals: { ...globals.node, ...globals.browser } }, rules: { 'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none' }] } },
  { files: ['tests/load/k6.js'], languageOptions: { globals: { __ENV: 'readonly' } } },
];
