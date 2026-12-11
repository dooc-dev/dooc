name: Versioned dooc.yaml interface
area: Runtime
status: Planned
priority: Normal
summary: |
  Publish a versioned JSON Schema for the dooc.yaml syntax. A manifest carries no in-band format version declaration. Its optional top-level version configures document versioning.

  Open any manifest the editor can correctly interpret from its declarations, even across interface major versions. Equivalent declarations written against different schema releases behave the same in a given editor. The running implementation version determines rendering and other runtime behavior.

  Each supported interface major guarantees safe reading across its minors in both directions. Test older editors with newer minors and newer editors with older minors. An editor can skip an unfamiliar declaration when it can still interpret the manifest correctly. Increment the minor for syntax changes that preserve this guarantee and the major when it breaks.
