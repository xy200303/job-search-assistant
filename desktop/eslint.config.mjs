import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['out/**', 'release/**', 'node_modules/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['scripts/**/*.mjs'],
    languageOptions: {
      globals: {
        Buffer: 'readonly',
        console: 'readonly',
        process: 'readonly',
      },
    },
  },
  {
    files: ['src/main/**/*.ts', 'src/preload/**/*.ts', 'src/shared/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@/*'],
              message: 'Process boundary violation: main/preload/shared must NEVER import renderer alias @/*.',
            },
          ],
          paths: [
            {
              name: 'better-sqlite3',
              message: 'better-sqlite3 is forbidden; use built-in node:sqlite in WAL mode.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/renderer/src/**/*.{ts,tsx}'],
    ignores: ['src/renderer/src/api/client.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        {
          name: 'fetch',
          message: 'Direct fetch() is forbidden outside src/renderer/src/api/client.ts.',
        },
      ],
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'axios',
              message: 'axios is forbidden; use src/renderer/src/api/client.ts.',
            },
            {
              name: '@ant-design/v5-patch-for-react-19',
              message: 'Ant Design 6 supports React 19 natively; v5 patch is forbidden.',
            },
          ],
        },
      ],
    },
  },
);
