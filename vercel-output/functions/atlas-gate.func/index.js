'use strict';

// Vercel entry (Build Output API v3, Node launcher). All logic lives in gate.js.
// The environment object is handed over by reference and is only read by the gate while it serves a
// request, so nothing is read at module load and there is no fallback if a variable is missing.

const path = require('node:path');
const { createProductionHandler } = require('./gate.js');

module.exports = createProductionHandler({
  env: process.env,
  dataRoot: path.join(__dirname, 'data'), // data/3j/{dp,area,fsi}.json, shipped with the function, never in static
});
