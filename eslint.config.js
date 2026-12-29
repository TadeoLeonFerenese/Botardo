import js from '@eslint/js';
import eslintConfigPrettier from 'eslint-config-prettier';
import tseslint from 'typescript-eslint';

export default [
  {
    ignores: ['dist/**', 'coverage/**', 'node_modules/**', '.atl/**', 'openspec/**', '.github/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ['src/**/*.ts'],
    rules: {
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
    },
  },
  {
    files: ['src/domain/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'fastify', message: 'Domain layer must remain pure (no HTTP framework).' },
            { name: 'drizzle-orm', message: 'Domain layer must remain pure (no database).' },
            { name: 'ws', message: 'Domain layer must remain pure (no network/WebSocket).' },
            { name: 'pino', message: 'Domain layer must remain pure (no logger adapter).' },
            { name: 'undici', message: 'Domain layer must remain pure (no HTTP client).' },
          ],
          patterns: [
            {
              group: ['node:*', '@fastify/*', '@libsql/*', 'drizzle-orm/*'],
              message:
                'Domain layer must remain pure (no Node built-ins, DB, or network adapters).',
            },
            {
              group: [
                '**/infrastructure/*',
                '**/infrastructure/**',
                '../infrastructure/*',
                '../infrastructure/**',
              ],
              message: 'Domain layer must not depend on infrastructure.',
            },
            {
              group: [
                '**/application/*',
                '**/application/**',
                '../application/*',
                '../application/**',
              ],
              message: 'Domain layer must not depend on application.',
            },
          ],
        },
      ],
      'no-restricted-properties': [
        'error',
        {
          object: 'process',
          property: 'env',
          message: 'Domain layer must not read process.env; inject config via ports/parameters.',
        },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'fetch', message: 'Domain layer must not perform network I/O.' },
        { name: 'WebSocket', message: 'Domain layer must not open WebSockets.' },
      ],
    },
  },
  {
    files: ['**/*.js', '**/*.mjs'],
    ...tseslint.configs.disableTypeChecked,
  },
  eslintConfigPrettier,
];
