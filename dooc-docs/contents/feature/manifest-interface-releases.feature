name: Independent releases for the dooc.yaml interface and editor
area: Release
status: Planned
priority: Normal
summary: |
  Give maintainers independent release targets for the interface and the dooc implementation. Dispatch an interface release to publish the JSON Schema for one major.minor version. Dispatch an implementation release to publish the package and binaries under their own dooc-v tag. Reserve the GitHub latest release used by the binary installer for implementation releases.

  Declare the canonical schema URL template in tracked release metadata. Authors and tools can look up an immutable schema by its published interface version using the proposed GitHub Releases template below. Use the resolved URL as the schema's $id.
  https://github.com/dooc-dev/dooc/releases/download/dooc-interface-v{major}.{minor}/dooc.schema.json

  Each editor release lists the interface majors for which it guarantees safe reading. Generate the public compatibility table from those release declarations. Outside the listed majors, an editor still opens any manifest whose declarations it can interpret correctly.
