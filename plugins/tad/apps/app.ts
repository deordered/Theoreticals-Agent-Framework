/** What TAD says or does differently from app to app. */
export type App = {
  /** The names of a repo's rules file and of the user's own. */
  repoRules: string;
  ownRules: string;
  /** Ends the report's sentence on the host app's tools for threads. */
  otherTools: string;
  /** The skill with the rules, in the plugin's folder. */
  rules: string;
  /** This and what follows is for `tad look` and `tad reviewer`. */
  describeRules: (file: string) => string;
  afterReview: string;
  describeAfterClaude: (root: string) => string;
  claudeFailed: string;
  /** Null in Claude Code. */
  other: Other | null;
};

/** An app that doesn't load Claude Code's own files. */
export type OtherApp = App & { other: Other };

type Other = {
  /** The value of TAD_APP, and the app's folder here. */
  name: string;
  /** What the user knows it as. */
  title: string;
  beforeCommit: string;
  /** Whether its model puts a whole command in quotes after `tad fails`. */
  quotesCommands: boolean;
  claudeIsHere: string;
  describeNext: (root: string, hasClaude: boolean) => string;
  sandbox: {
    beforeChecks: string;
    failed: string;
    passed: string;
    noClaude: string;
    commitInOneCommand: string;
  };
};
