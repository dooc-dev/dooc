// The sample plugins plus the local pull-request provider of the development workspaces.
import sample from "../sample/examples/reader-plugins/index.mjs";
import { demoGitOrigin } from "./dev-git-origin.mjs";

export default { ...sample, gitOrigin: demoGitOrigin };
