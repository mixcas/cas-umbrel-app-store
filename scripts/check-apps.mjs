#!/usr/bin/env node

import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import process from "node:process";

function parseArgs(argv) {
  const options = {
    root: process.cwd(),
    baseRef: process.env.CHECK_BASE_REF || null,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--root" || arg === "--base-ref") {
      const value = argv[++index];
      if (!value) usage(`Missing value for ${arg}.`);
      if (arg === "--root") options.root = path.resolve(value);
      else options.baseRef = value;
    } else if (arg === "-h" || arg === "--help") {
      usage(null, 0);
    } else {
      usage(`Unknown option ${arg}.`);
    }
  }

  return options;
}

function usage(error, exitCode = 2) {
  const message = "Usage: node scripts/check-apps.mjs [--root PATH] [--base-ref REF]";
  if (error) console.error(error);
  console.error(message);
  process.exit(exitCode);
}

const options = parseArgs(process.argv.slice(2));
const root = options.root;
const umbrelAppsDir = path.resolve(
  process.env.UMBREL_APPS_DIR || path.join(root, "..", "umbrel-apps"),
);
const linterPath = path.join(umbrelAppsDir, ".tools", "lint-apps.mjs");
const packagePath = path.join(umbrelAppsDir, "package.json");

if (!fs.existsSync(linterPath) || !fs.existsSync(packagePath)) {
  console.error(
    `Could not find the upstream umbrel-apps checkout at ${umbrelAppsDir}. ` +
      "Set UMBREL_APPS_DIR to an umbrel-apps clone.",
  );
  process.exit(2);
}

let YAML;
try {
  const require = createRequire(packagePath);
  YAML = require("yaml");
} catch (error) {
  console.error(
    `Could not load the yaml package from ${umbrelAppsDir}/node_modules. ` +
      `Run \`npm ci --ignore-scripts\` in ${umbrelAppsDir}.\n${error.message}`,
  );
  process.exit(2);
}

const issues = [];
const seenIssues = new Set();
const appDirs = discoverAppDirs();

function discoverAppDirs() {
  return fs
    .readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
    .map((entry) => entry.name)
    .filter((app) => fs.existsSync(path.join(root, app, "umbrel-app.yml")))
    .sort();
}

function addIssue(rule, file, message) {
  const key = `${rule}\0${file}\0${message}`;
  if (seenIssues.has(key)) return;
  seenIssues.add(key);
  issues.push({ rule, file, message });
}

function report() {
  for (const issue of issues) {
    console.log(`ERROR ${issue.rule} ${issue.file}`);
    console.log(`  ${issue.message}`);
  }
  if (issues.length === 0) {
    console.log("Store checks passed.");
  } else {
    console.log(`${issues.length} error(s).`);
  }
}

function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function collectStrings(value, output = []) {
  if (typeof value === "string") {
    output.push(value);
  } else if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, output);
  } else if (isObject(value)) {
    for (const item of Object.values(value)) collectStrings(item, output);
  }
  return output;
}

function environmentEntries(environment) {
  const entries = [];
  if (Array.isArray(environment)) {
    for (const entry of environment) {
      if (typeof entry !== "string") continue;
      const equals = entry.indexOf("=");
      if (equals === -1) entries.push([entry, ""]);
      else entries.push([entry.slice(0, equals), entry.slice(equals + 1)]);
    }
  } else if (isObject(environment)) {
    for (const [key, value] of Object.entries(environment)) {
      entries.push([
        key,
        value === null || value === undefined ? "" : String(value),
      ]);
    }
  }
  return entries;
}

function hostnameFromAuthority(authority) {
  let value = String(authority).trim();
  if (!value) return "";

  if (value.startsWith("[")) {
    const end = value.indexOf("]");
    return (end === -1 ? value.slice(1) : value.slice(1, end)).toLowerCase();
  }

  value = value.split("/", 1)[0];
  const colon = value.indexOf(":");
  if (colon !== -1) value = value.slice(0, colon);
  return value.replace(/^\.+|\.+$/g, "").toLowerCase();
}

function extractUrlHosts(text) {
  const hosts = [];
  const urlPattern = /\b[a-zA-Z][a-zA-Z0-9+.-]*:\/\/([^\s"'`/?#),;]+)/g;
  for (const match of String(text).matchAll(urlPattern)) {
    let authority = match[1];
    const at = authority.lastIndexOf("@");
    if (at !== -1) authority = authority.slice(at + 1);
    authority = authority.replace(/\}+$/, "");
    const host = hostnameFromAuthority(authority);
    if (host) hosts.push(host);
  }
  return hosts;
}

function hostTokens(value) {
  return String(value)
    .split(/[\s,]+/)
    .map((token) => token.trim())
    .filter(Boolean)
    .map((token) => {
      let candidate = token.replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//, "");
      const at = candidate.lastIndexOf("@");
      if (at !== -1) candidate = candidate.slice(at + 1);
      const host = hostnameFromAuthority(candidate);
      if (!host || host.includes("$")) return null;
      return host;
    })
    .filter(Boolean);
}

function checkServiceHosts(app, service, config, serviceNames, file) {
  const reportHost = (host, source) => {
    if (!serviceNames.has(host)) return;
    addIssue(
      "hostname.shared-network",
      file,
      `Service \`${service}\` uses bare compose service name \`${host}\` in ${source}; ` +
        `use \`${app}_${host}_1\` (all apps share umbrel_main_network).`,
    );
  };

  for (const [key, value] of environmentEntries(config.environment)) {
    if (/(^|_)(HOST|HOSTNAME)$/i.test(key)) {
      for (const host of hostTokens(value)) {
        reportHost(host, `environment variable ${key}`);
      }
    }
    for (const host of extractUrlHosts(value)) {
      reportHost(host, `environment variable ${key}`);
    }
  }

  for (const [field, value] of [
    ["command", config.command],
    ["entrypoint", config.entrypoint],
    ["healthcheck", config.healthcheck],
  ]) {
    for (const text of collectStrings(value)) {
      for (const host of extractUrlHosts(text)) reportHost(host, field);
    }
  }
}

function splitShellTokens(input) {
  const tokens = [];
  let token = "";
  let hasToken = false;
  let quote = null;

  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];

    if (quote === "'") {
      if (char === "'") quote = null;
      else token += char;
      continue;
    }

    if (quote === '"') {
      if (char === '"') {
        quote = null;
      } else if (
        char === "\\" &&
        index + 1 < input.length &&
        ['"', "\\", "$", "`", "\n"].includes(input[index + 1])
      ) {
        index += 1;
        if (input[index] !== "\n") token += input[index];
      } else {
        token += char;
      }
      continue;
    }

    if (char === "'" || char === '"') {
      quote = char;
      hasToken = true;
      continue;
    }
    if (char === "\\" && index + 1 < input.length) {
      index += 1;
      token += input[index];
      hasToken = true;
      continue;
    }
    if (/\s/.test(char)) {
      if (hasToken) {
        tokens.push(token);
        token = "";
        hasToken = false;
      }
      continue;
    }
    token += char;
    hasToken = true;
  }

  if (hasToken) tokens.push(token);
  return tokens;
}

function isShellToken(token) {
  return typeof token === "string" && /^(?:\/(?:usr\/)?bin\/)?(?:sh|bash|dash|ash)$/.test(token);
}

function shellScriptBlocks(value) {
  const tokenLists = [];
  if (typeof value === "string") tokenLists.push(splitShellTokens(value));
  else if (Array.isArray(value)) tokenLists.push(value.map((item) => String(item)));

  const blocks = [];
  for (const tokens of tokenLists) {
    for (let index = 0; index < tokens.length - 2; index += 1) {
      if (!isShellToken(tokens[index])) continue;
      if (!/^-[a-zA-Z]*c[a-zA-Z]*$/.test(tokens[index + 1])) continue;
      if (typeof tokens[index + 2] === "string") blocks.push(tokens[index + 2]);
    }
  }
  return blocks;
}

function extractManageShellBlocks(script) {
  const blocks = [];
  const commandPattern =
    /(?:^|[\s;&|()])(?:[A-Za-z0-9_.-]*manage(?:\.py)?|(?:\S*\/)?python3?\s+[^\s;&|()]*manage(?:\.py)?)\s+shell\s+-c\s+/g;

  let match;
  while ((match = commandPattern.exec(script))) {
    let index = match.index + match[0].length;
    const quote = script[index];
    let code = "";

    if (quote === "'" || quote === '"') {
      index += 1;
      while (index < script.length) {
        const char = script[index];
        if (quote === '"' && char === "\\" && index + 1 < script.length) {
          code += script[index + 1];
          index += 2;
          continue;
        }
        if (char === quote) {
          index += 1;
          break;
        }
        code += char;
        index += 1;
      }
      commandPattern.lastIndex = index;
    } else {
      const end = script.slice(index).search(/\s|;|&|\|/);
      const stop = end === -1 ? script.length : index + end;
      code = script.slice(index, stop);
      commandPattern.lastIndex = stop;
    }

    if (code.trim() !== "") blocks.push(code);
  }

  return blocks;
}

function checkServiceScripts(app, service, config, file) {
  const blocks = [];
  for (const [field, value] of [
    ["command", config.command],
    ["entrypoint", config.entrypoint],
  ]) {
    for (const script of shellScriptBlocks(value)) blocks.push({ field, script });
  }

  if (isObject(config.healthcheck) && Array.isArray(config.healthcheck.test)) {
    const [mode, script] = config.healthcheck.test;
    if (mode === "CMD-SHELL" && typeof script === "string") {
      blocks.push({ field: "healthcheck", script });
    }
  }

  for (const { field, script } of blocks) {
    const unescaped = script.replaceAll("$$", "$");
    const shellResult = spawnSync("sh", ["-n"], {
      input: unescaped,
      encoding: "utf8",
    });
    if (shellResult.error) {
      addIssue(
        "script.shell",
        file,
        `Service \`${service}\` ${field}: could not run \`sh -n\`: ${shellResult.error.message}`,
      );
    } else if (shellResult.status !== 0) {
      const detail = (shellResult.stderr || "").trim().replace(/\n/g, " ");
      addIssue(
        "script.shell",
        file,
        `Service \`${service}\` ${field} has invalid shell syntax${detail ? `: ${detail}` : "."}`,
      );
    }

    extractManageShellBlocks(unescaped).forEach((code, index) => {
      const result = spawnSync(
        "python3",
        [
          "-c",
          "import sys; compile(sys.stdin.read(), sys.argv[1], 'exec')",
          `embedded-python-${index + 1}`,
        ],
        { input: code, encoding: "utf8" },
      );
      if (result.error) {
        addIssue(
          "script.python",
          file,
          `Service \`${service}\` ${field}: could not run \`python3\`: ${result.error.message}`,
        );
      } else if (result.status !== 0) {
        const detail = (result.stderr || "").trim().replace(/\n/g, " ");
        addIssue(
          "script.python",
          file,
          `Service \`${service}\` ${field} has invalid embedded Python syntax: ${detail}`,
        );
      }
    });
  }
}

function checkApp(app) {
  const composePath = path.join(root, app, "docker-compose.yml");
  if (!fs.existsSync(composePath)) return;

  const file = `${app}/docker-compose.yml`;
  let compose;
  try {
    compose = YAML.parse(fs.readFileSync(composePath, "utf8"), { merge: true });
  } catch (error) {
    addIssue("compose.parse", file, `Could not parse ${file}: ${error.message}`);
    return;
  }

  if (!isObject(compose) || !isObject(compose.services)) return;
  const serviceNames = new Set(Object.keys(compose.services));

  for (const [service, config] of Object.entries(compose.services)) {
    if (!isObject(config)) continue;
    checkServiceHosts(app, service, config, serviceNames, file);
    checkServiceScripts(app, service, config, file);
  }
}

function gitLines(args, failureMessage) {
  try {
    return execFileSync("git", ["-C", root, ...args], { encoding: "utf8" })
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  } catch (error) {
    addIssue(
      "git.base-ref",
      ".",
      failureMessage ||
        `Could not compare changed files against base ref \`${options.baseRef}\`: ${error.message}`,
    );
    return null;
  }
}

function changedFilesAgainstBase() {
  let mergeBase;
  try {
    mergeBase = execFileSync(
      "git",
      ["-C", root, "merge-base", options.baseRef, "HEAD"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    ).trim();
  } catch (error) {
    addIssue(
      "git.base-ref",
      ".",
      `Could not resolve a merge base for \`${options.baseRef}\`: ${error.message}`,
    );
    return null;
  }

  const changed = gitLines(["diff", "--name-only", mergeBase]);
  if (!changed) return null;
  const untracked = gitLines(
    ["ls-files", "--others", "--exclude-standard"],
    "Could not list untracked files for the version bump check.",
  );
  if (!untracked) return null;

  return {
    files: [...new Set([...changed, ...untracked])].sort(),
    mergeBase,
  };
}

function manifestVersionAtBase(app, ref) {
  let content;
  try {
    content = execFileSync(
      "git",
      ["-C", root, "show", `${ref}:${app}/umbrel-app.yml`],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    );
  } catch {
    return null;
  }

  try {
    const manifest = YAML.parse(content);
    return isObject(manifest) && manifest.version !== undefined ? manifest.version : null;
  } catch (error) {
    addIssue(
      "version.base-manifest",
      `${app}/umbrel-app.yml`,
      `Could not parse ${app}/umbrel-app.yml at ${ref}: ${error.message}`,
    );
    return null;
  }
}

function checkVersionBumps() {
  if (!options.baseRef) {
    console.log("Base ref not set; skipping manifest version bump check.");
    return;
  }

  const base = changedFilesAgainstBase();
  if (!base) return;

  const filesByApp = new Map();
  for (const file of base.files) {
    const [app, ...relativeParts] = file.split("/");
    if (relativeParts.length === 0 || !appDirs.includes(app)) continue;
    if (relativeParts.join("/") === "README.md") continue;

    if (!filesByApp.has(app)) filesByApp.set(app, []);
    filesByApp.get(app).push(file);
  }

  for (const [app, files] of filesByApp) {
    const baseVersion = manifestVersionAtBase(app, base.mergeBase);
    if (baseVersion === null) continue;

    let currentManifest;
    try {
      currentManifest = YAML.parse(
        fs.readFileSync(path.join(root, app, "umbrel-app.yml"), "utf8"),
      );
    } catch (error) {
      addIssue(
        "version.current-manifest",
        `${app}/umbrel-app.yml`,
        `Could not parse current manifest: ${error.message}`,
      );
      continue;
    }
    if (!isObject(currentManifest)) continue;

    if (String(currentManifest.version) === String(baseVersion)) {
      addIssue(
        "version.bump",
        `${app}/umbrel-app.yml`,
        `App files changed (${files.join(", ")}) without bumping manifest version ` +
          `\`${baseVersion}\`. Bump \`version\` (for example with a \`-patch.N\` suffix) ` +
          "so umbrelOS offers the update.",
      );
    }
  }
}

if (appDirs.length === 0) {
  console.log("No apps found.");
} else {
  console.log(`Running upstream app linter for ${appDirs.join(", ")}`);
  const lintResult = spawnSync(
    process.execPath,
    [linterPath, ...appDirs, "--root", root, "--check-images"],
    { stdio: "inherit" },
  );
  if (lintResult.error) {
    addIssue(
      "upstream-lint",
      ".tools/lint-apps.mjs",
      `Could not run upstream linter: ${lintResult.error.message}`,
    );
  } else if (lintResult.status !== 0) {
    addIssue(
      "upstream-lint",
      ".tools/lint-apps.mjs",
      `Upstream linter exited with status ${lintResult.status ?? "unknown"}.`,
    );
  }
}

for (const app of appDirs) checkApp(app);
checkVersionBumps();
report();
process.exit(issues.length > 0 ? 1 : 0);
