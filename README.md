# omp-server

`omp-server` is a multi-protocol LLM gateway backed by the `omp` agent SDK.

## Installation and Usage

`omp-server` is designed to be run as an `oh-my-pi` plugin. By adding this package to your `oh-my-pi` setup, it automatically registers itself via the `omp.hooks` configuration in `package.json` and runs the server in the background when `oh-my-pi` launches.

### Standalone Mode

You can also run the server independently without `oh-my-pi` by executing:

```bash
bun install
bun run src/index.ts
```
