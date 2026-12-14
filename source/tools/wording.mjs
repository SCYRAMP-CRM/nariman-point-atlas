// The private list of wording patches for the old viewer's strings is not part of the public package.
// build-app.mjs imports WORDING and WORDING_RE: with these empty lists the build runs without those patches.
export const WORDING = [];
export const WORDING_RE = [];
