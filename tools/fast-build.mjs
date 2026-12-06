import { spawn } from "node:child_process";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const suffixIds = { reva: ["0483", "DF11"], revb: ["3297", "2003"] };

function run(command, args, options) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { ...options, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve(output) : reject(Object.assign(new Error("compile failed"), { log: output }))));
  });
}

function shell(script, options) {
  return run("bash", ["-c", script], options);
}

function dependencyFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return dependencyFiles(path);
    return entry.name.endsWith(".d") ? [path] : [];
  });
}

function objectsIncluding(objectDir, keymapPath) {
  return dependencyFiles(objectDir)
    .map((path) => readFileSync(path, "utf8"))
    .filter((text) => text.includes(keymapPath))
    .map((text) => text.replace(/\\\n/g, " ").split(/\s+/))
    .map(([target, source]) => ({ object: target.replace(/:$/, ""), source }));
}

function uniqueObjects(objectDir) {
  const words = readFileSync(join(objectDir, "obj.txt"), "utf8").split(/\s+/).filter(Boolean);
  return [...new Set(words)].join(" ");
}

export function paths(qmkDir, revision, keymapName) {
  const objectDir = join(qmkDir, ".build", `obj_zsa_moonlander_${revision}_${keymapName}`);
  return {
    objectDir,
    keymapFile: join(qmkDir, "keyboards", "zsa", "moonlander", "keymaps", keymapName, "keymap.c"),
    elf: join(qmkDir, ".build", `fast_${revision}_${keymapName}.elf`),
    bin: join(qmkDir, ".build", `fast_${revision}_${keymapName}.bin`),
  };
}

export function fastBuildPossible(qmkDir, revision, keymapName) {
  const { objectDir, keymapFile } = paths(qmkDir, revision, keymapName);
  return existsSync(join(objectDir, "cflags.txt")) && existsSync(join(objectDir, "obj.txt")) && existsSync(keymapFile);
}

export async function fastBuild({ qmkDir, revision, keymapName, keymapText, toolchainBin, toolsBin }) {
  const { objectDir, keymapFile, elf, bin } = paths(qmkDir, revision, keymapName);
  writeFileSync(keymapFile, keymapText);
  const relativeObjectDir = relative(qmkDir, objectDir);
  const keymapPath = relative(qmkDir, keymapFile);
  const targets = objectsIncluding(objectDir, keymapPath);
  if (!targets.length) throw new Error("no objects depend on keymap.c; run a full build");
  const cflags = `$(cat ${relativeObjectDir}/cflags.txt)`;
  const compiles = targets.map(({ object, source }) => `arm-none-eabi-gcc -c ${cflags} ${source} -o ${object}`);
  const link = `arm-none-eabi-gcc ${cflags} ${uniqueObjects(objectDir)} --output ${elf} $(cat ${relativeObjectDir}/ldflags.txt)`;
  const [vendor, product] = suffixIds[revision];
  const script = [
    "set -e",
    ...compiles.map((command) => `eval "${command}"`),
    `eval "${link}"`,
    `arm-none-eabi-objcopy -O binary ${elf} ${bin}`,
    `dfu-suffix -v ${vendor} -p ${product} -a ${bin} >/dev/null`,
  ].join("\n");
  await shell(script, { cwd: qmkDir, env: { ...process.env, PATH: `${toolchainBin}:${process.env.PATH}:${toolsBin}` } });
  return readFileSync(bin);
}
