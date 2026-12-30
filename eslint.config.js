import js from '@eslint/js';
import ts from 'typescript-eslint';
export default ts.config(
  { ignores: ['reference-projects/**', '.claude/**', 'node_modules/**', 'dist/**', 'site/dist/**', 'test-artifacts/**', 'playwright-report/**', 'test-results/**', '.opensinnoh-cache/**', 'mods/**', '.lantern-cache/**', '.lantern-nds-cache/**'] },
  js.configs.recommended,
  ...ts.configs.recommended,
  { rules: { '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }] } },
  // The page asks before it is left in play, but not when OpenSinnoh opens it again.
  {
    files: ['packages/app/src/**/*.ts'],
    ignores: ['packages/app/src/leave-guard.ts'],
    rules: { 'no-restricted-properties': ['error', ...['reload', 'replace'].map((property) => ({ object: 'location', property, message: 'Use reopen (leave-guard.ts).' }))] },
  },
  // The game's state comes from its seed and its input alone: the gate plays each ROM replay once and relies on it (tests/replay.ts).
  {
    files: ['packages/{core,contracts,text,script,vm,world,battle,menus,game,services}/src/**/*.ts'],
    ignores: ['**/*.test.ts', '**/*{testing,fixture,rom-battle}.ts'],
    rules: {
      'no-restricted-properties': ['error', { object: 'Math', property: 'random', message: 'Use the seeded PRNG.' }, ...['Date', 'performance'].map((object) => ({ object, property: 'now', message: 'Use the game clock.' }))],
      'no-restricted-syntax': ['error', { selector: "NewExpression[callee.name='Date'][arguments.length=0]", message: 'Use the game clock.' }],
      'no-restricted-globals': ['error', ...['window', 'document', 'navigator', 'location', 'localStorage', 'sessionStorage', 'indexedDB', 'fetch', 'crypto', 'process', 'setTimeout', 'setInterval', 'requestAnimationFrame'].map((name) => ({ name, message: 'The simulation runs without a browser and without Node.' }))],
    },
  },
);
