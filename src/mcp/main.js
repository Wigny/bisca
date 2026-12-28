#!/usr/bin/env node
// @ts-check
/** @file Runs the MCP server for a client on this computer, over standard input and output. */
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { Player } from './player.js';
import { createServer } from './server.js';

// Standard output is for the protocol alone.
console.log = console.info = console.debug = console.error;

const player = new Player();
let stopping = false;
const stop = async () => {
  if (stopping) return;
  stopping = true;
  await player.stop().catch((error) => console.error(error));
  process.exit(0);
};
process.stdin.on('end', stop);
process.stdin.on('close', stop);
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

await createServer(player).connect(new StdioServerTransport());
