// Example team audit plugin for skilllocks v0.4.
// A plugin is ordinary JavaScript executed in the skilllocks process. Only
// load plugin files that your team reviews and trusts.
export default {
  name: 'team-rules',
  rules: [
    {
      id: 'TEAM-PROD-DEPLOY',
      severity: 'medium',
      message: 'production deployment command needs team review',
      pattern: '\\b(kubectl|helm)\\b[^\\n]*\\b(prod|production)\\b',
      flags: 'i',
    },
    {
      id: 'TEAM-TODO',
      severity: 'low',
      message: 'unfinished TODO left in skill instructions',
      pattern: '\\bTODO\\b',
    },
    {
      // Plugins can use a function when a regex is not enough. ctx.line is the
      // 1-based line number, ctx.raw is the original text, ctx.decoded has
      // control characters made visible, and ctx.file/skill identify the file.
      id: 'TEAM-LONG-LINE',
      severity: 'info',
      message: 'line exceeds 200 characters',
      test: (line, ctx) => (line.length > 200 ? `line ${ctx.line} exceeds 200 characters` : false),
    },
  ],
};
