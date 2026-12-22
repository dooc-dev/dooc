// The standalone build supplies a reader for the same immutable files as npm.
export const embeddedEngine: ((name: string) => Buffer) | undefined = undefined;
