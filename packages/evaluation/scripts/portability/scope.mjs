export const inScope = (file) =>
  !file
    .split('/')
    .some((part) =>
      [
        'test',
        'tests',
        '__tests__',
        'fixtures',
        'scripts',
        'docs',
        'documentation',
        'node_modules',
        'dist',
        'build',
        'coverage',
        'results',
      ].includes(part),
    ) &&
  !/(?:\.(?:spec|test)\.[cm]?[jt]sx?$|\.d\.[cm]?ts$|(?:^|\/)(?:pnpm-lock\.yaml|package-lock\.json)$|\.md$)/.test(
    file,
  );
