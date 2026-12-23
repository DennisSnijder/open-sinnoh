import js from '@eslint/js';
import ts from 'typescript-eslint';
export default ts.config(
  { ignores: ['reference-projects/**', '.claude/**', 'node_modules/**', 'dist/**', 'site/dist/**', 'test-artifacts/**', 'playwright-report/**', 'test-results/**', '.opensinnoh-cache/**', 'mods/**', '.lantern-cache/**', '.lantern-nds-cache/**'] },
  js.configs.recommended,
  ...ts.configs.recommended,
  { rules: { '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }] } },
  // The game's state comes from its seed and its input alone: the gate plays each ROM replay once and relies on it (tests/replay.ts).
  {
    files: ['packages/{core,contracts,text,vm,world,battle,menus,game}/src/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-properties': ['error', { object: 'Math', property: 'random', message: 'Use the seeded PRNG.' }, ...['Date', 'performance'].map((object) => ({ object, property: 'now', message: 'Use the game clock.' }))],
    },
  },
);
