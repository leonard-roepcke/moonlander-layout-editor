#!/usr/bin/env node
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fastBuild, fastBuildPossible } from "./fast-build.mjs";

const port = Number(process.env.MOONLANDER_HELPER_PORT ?? 7654);
const toolsDir = dirname(fileURLToPath(import.meta.url));
const cacheDir = process.env.MOONLANDER_CACHE ?? join(homedir(), ".cache", "moonlander-layout-editor");
const workDir = join(cacheDir, "app_build");
const qmkDir = join(cacheDir, "qmk_firmware");
const toolchainBin = join(process.env.ARM_TOOLCHAIN ?? join(homedir(), ".local", "share", "arm-gnu-toolchain"), "bin");
const keymapName = "layout_editor_layout";
const fingerprintFile = join(workDir, "fingerprints.json");
const maxBodyBytes = 2 * 1024 * 1024;
const buildTimeout = 10 * 60 * 1000;
const allowedOrigins = [/^https:\/\/leonard-roepcke\.github\.io$/, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/];
const revisions = ["reva", "revb"];
const defaultFiles = { "keymap.json": '{\n    "modules": ["zsa/defaults"]\n}\n', "rules.mk": "", "config.h": "" };

let queue = Promise.resolve();

function originAllowed(origin) {
  return !origin || allowedOrigins.some((pattern) => pattern.test(origin));
}

function corsHeaders(origin) {
  if (!origin) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type",
    "Access-Control-Allow-Private-Network": "true",
    "Access-Control-Expose-Headers": "x-build-seconds, x-build-mode, x-revision",
    Vary: "Origin",
  };
}

function send(response, status, headers, body) {
  response.writeHead(status, headers);
  response.end(body);
}

function sendJson(response, status, origin, value) {
  send(response, status, { ...corsHeaders(origin), "content-type": "application/json" }, JSON.stringify(value));
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    request.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBodyBytes) reject(new Error("request too large"));
      chunks.push(chunk);
    });
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    request.on("error", reject);
  });
}

function safeRulesMk(text) {
  const lines = text.split("\n").map((line) => line.trim()).filter((line) => line && !line.startsWith("#"));
  const unsafe = lines.find((line) => !/^[A-Z0-9_]+\s*[+:?]?=\s*[A-Za-z0-9_ .-]*$/.test(line));
  if (unsafe) throw new Error(`rules.mk line not allowed by the build helper: ${unsafe}`);
  return `${lines.join("\n")}\n`;
}

function validatedFiles(files) {
  if (typeof files?.["keymap.c"] !== "string") throw new Error("keymap.c is missing");
  const merged = { ...defaultFiles, ...Object.fromEntries(Object.entries(files).filter(([name]) => name in defaultFiles || name === "keymap.c")) };
  const modules = JSON.parse(merged["keymap.json"]).modules ?? [];
  if (!modules.every((name) => /^zsa\/[a-z_]+$/.test(name))) throw new Error("keymap.json may only use zsa/* modules");
  return { ...merged, "rules.mk": safeRulesMk(merged["rules.mk"]) };
}

function runBuild(folder, revision, outputDir) {
  return new Promise((resolve, reject) => {
    const child = spawn(join(toolsDir, "build-firmware.sh"), [folder, revision, outputDir], { stdio: ["ignore", "pipe", "pipe"] });
    let log = "";
    const append = (chunk) => {
      log = (log + chunk.toString()).slice(-20000);
    };
    child.stdout.on("data", append);
    child.stderr.on("data", append);
    const timer = setTimeout(() => child.kill("SIGTERM"), buildTimeout);
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(log);
      else reject(Object.assign(new Error("compile failed"), { log }));
    });
  });
}

function settingsFingerprint(files) {
  return JSON.stringify([files["config.h"], files["rules.mk"], files["keymap.json"]]);
}

function storedFingerprints() {
  return existsSync(fingerprintFile) ? JSON.parse(readFileSync(fingerprintFile, "utf8")) : {};
}

async function build(files, revision) {
  const fingerprint = settingsFingerprint(files);
  const canBeFast = storedFingerprints()[revision] === fingerprint && fastBuildPossible(qmkDir, revision, keymapName);
  if (canBeFast) {
    const started = Date.now();
    const binary = await fastBuild({ qmkDir, revision, keymapName, keymapText: files["keymap.c"], toolchainBin, toolsBin: join(toolsDir, "bin") });
    return { binary, seconds: (Date.now() - started) / 1000, mode: "fast" };
  }
  const result = await fullBuild(files, revision);
  writeFileSync(fingerprintFile, JSON.stringify({ ...storedFingerprints(), [revision]: fingerprint }));
  return result;
}

async function fullBuild(files, revision) {
  const folder = join(workDir, "layout");
  const outputDir = join(workDir, "output");
  rmSync(folder, { recursive: true, force: true });
  rmSync(outputDir, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  Object.entries(files).forEach(([name, content]) => writeFileSync(join(folder, name), content));
  const started = Date.now();
  await runBuild(folder, revision, outputDir);
  return { binary: readFileSync(join(outputDir, `moonlander_${revision}.bin`)), seconds: (Date.now() - started) / 1000, mode: "full" };
}

function compileErrors(log) {
  const errorLines = log.split("\n").filter((line) => /error|Error/.test(line));
  return (errorLines.length ? errorLines : log.split("\n")).slice(-25).join("\n");
}

async function handleBuild(request, response, origin) {
  let payload;
  try {
    payload = JSON.parse(await readBody(request));
    if (!revisions.includes(payload.revision)) throw new Error("revision must be reva or revb");
    payload.files = validatedFiles(payload.files);
  } catch (error) {
    return sendJson(response, 400, origin, { error: error.message });
  }
  const job = queue.then(() => build(payload.files, payload.revision));
  queue = job.catch(() => undefined);
  try {
    const { binary, seconds, mode } = await job;
    send(response, 200, { ...corsHeaders(origin), "content-type": "application/octet-stream", "x-build-seconds": seconds.toFixed(1), "x-build-mode": mode, "x-revision": payload.revision }, binary);
  } catch (error) {
    sendJson(response, 422, origin, { error: "The layout did not compile.", log: compileErrors(error.log ?? error.message) });
  }
}

function handle(request, response) {
  const origin = request.headers.origin;
  if (!originAllowed(origin)) return sendJson(response, 403, undefined, { error: "origin not allowed" });
  if (request.method === "OPTIONS") return send(response, 204, corsHeaders(origin));
  if (request.method === "GET" && request.url === "/health") return sendJson(response, 200, origin, { ok: true, name: "moonlander-build-helper", version: 1 });
  if (request.method === "POST" && request.url === "/build") return handleBuild(request, response, origin);
  return sendJson(response, 404, origin, { error: "not found" });
}

createServer(handle).listen(port, "127.0.0.1", () => console.log(`moonlander build helper on http://127.0.0.1:${port}`));
