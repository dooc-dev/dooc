// Some suites compute routes and diagrams while importing fixtures. Load just
// the binding before collection, leaving platform and network mocks to the suite.
import "../../packages/engine/src/compiler/engine-host.js";
