# SRC/PROTO

Generated Cursor protocol bindings live here.

## Files
- `index.ts` is a barrel re-export for the generated module.
- `agent_pb.ts` is generated protobuf output and is committed to the repo.

## Rules
- Do not edit `agent_pb.ts` by hand.
- Keep parent imports pointed at `./proto`, not `./proto/agent_pb`.
- There is no `.proto` source file in this repository.
- Regenerate the bindings with the repo's `buf`-based pipeline when Cursor updates the protocol.
- Biome linting and formatting are disabled for this directory.
