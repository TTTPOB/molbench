#!/usr/bin/env node
import { main } from '../lib/cli.ts';
import { localServiceProxyEnv } from '@molbench/config';

Object.assign(process.env, localServiceProxyEnv());
process.exitCode = await main(process.argv.slice(2));
