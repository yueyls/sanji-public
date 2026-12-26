#!/usr/bin/env node
import { main } from '../src/main.ts'

const code = await main(process.argv.slice(2), {
  stdout: (s) => process.stdout.write(s + '\n'),
  stderr: (s) => process.stderr.write(s + '\n'),
  cwd: process.cwd(),
})
process.exitCode = code
