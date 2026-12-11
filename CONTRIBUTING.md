# Contributing

Follow the [quickstart](README.md) to install dependencies and run the app. From the repository root:

```sh
corepack yarn lint
corepack yarn typecheck
corepack yarn test
corepack yarn build
corepack yarn build:cli
```

The test suite covers the controller, CLI, and algorithm API. Install the Python dependencies to include the API check. If you change the shared protocol, run `corepack yarn generate:schema` and include the generated files.
