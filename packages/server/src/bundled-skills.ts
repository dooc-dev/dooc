import { fileURLToPath } from "node:url";
import { type ProjectSkill, readProjectSkills } from "../../engine/src/compiler/skills.js";
import { prebuilt, readReaderAsset } from "./assets.js";

type StoredSkill = Omit<ProjectSkill, "files"> & { files: [string, string][] };

/** dooc's own skills. A source checkout reads the handbook that the build packages. */
export const readBundledSkills = (): ProjectSkill[] =>
    prebuilt
        ? (JSON.parse(readReaderAsset("skills.json").toString("utf8")) as StoredSkill[]).map(
              (skill) => ({
                  ...skill,
                  files: new Map(
                      skill.files.map(([name, data]) => [name, Buffer.from(data, "base64")]),
                  ),
              }),
          )
        : readProjectSkills(fileURLToPath(new URL("../../../", import.meta.url)));
