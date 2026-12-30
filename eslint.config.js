const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
  { ignores: ['coverage/', 'uploads/'] },
  js.configs.recommended,
  {
    languageOptions: { ecmaVersion: 2024, sourceType: 'commonjs', globals: globals.node },
    rules: {
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'no-var': 'error',
      'prefer-const': 'error',
      // * A leading underscore marks what is required but not used
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    // * The CLI always passes both arguments to every migration and seeder
    files: ['src/migrations/**', 'src/seeders/**', 'src/seeders-demo/**'],
    rules: { 'no-unused-vars': ['error', { args: 'none' }] },
  },
];
