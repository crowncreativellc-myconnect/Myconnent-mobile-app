module.exports = {
  root: true,
  extends: ['expo'],
  ignorePatterns: ['node_modules/', '.expo/', 'dist/', 'web-build/', 'supabase/functions/'],
  rules: {
    'react/no-unescaped-entities': 'off',
    // TypeScript already validates namespace members; this rule false-positives
    // on expo-notifications' `export *` re-exports.
    'import/namespace': 'off',
    // React Compiler rules introduced with the SDK 58 eslint-config-expo.
    // Downgraded to warnings until existing code is migrated.
    'react-hooks/refs': 'warn',
    'react-hooks/set-state-in-effect': 'warn',
    'react-hooks/static-components': 'warn',
    'react-hooks/preserve-manual-memoization': 'warn',
  },
};
