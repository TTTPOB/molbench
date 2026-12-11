// Resolve at runtime so bundled bridge code reads the same authoritative file.
const { readFileSync } = require('node:fs');
module.exports = readFileSync(require.resolve('@molbench/protocol/molbench.proto'), 'utf8');
