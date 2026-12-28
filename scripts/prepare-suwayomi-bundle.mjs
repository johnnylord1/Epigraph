import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

import JSZip from "jszip";

const WINDOWS_JAVA21_ARCHIVE = Object.freeze({
  version: "v2.1.1867",
  url: "https://github.com/Suwayomi/Suwayomi-Server/releases/download/v2.1.1867/Suwayomi-Server-v2.1.1867-windows-x64.zip",
  sha256: "ab6687d278e0dd0984f67abbc853511a7e764f84b126a35d09bfd9b0307321ff",
  requiredFiles: Object.freeze([
    Object.freeze({
      path: "bin/Suwayomi-Server.jar",
      sha256: "51e307c2581e4e1a002991ab3e3a77503c8b074c42695987a984a7382d0ac5af",
    }),
    Object.freeze({
      path: "jre/bin/java.exe",
      sha256: "8853c818fd84d27656b4ce1cc97371e9542e83540899b000a91b0770be40421b",
    }),
    Object.freeze({
      path: "jre/bin/javaw.exe",
      sha256: "8422c3ab62ce8c2ab0104bbb8a156018dfc6ce9bc41bb787d57a8df704c5fce5",
    }),
    Object.freeze({
      path: "jre/bin/server/jvm.dll",
      sha256: "d6a6eb00ed6c9fa618d45513e846c476605c1c00c226692461b26ac1f387a6df",
    }),
    Object.freeze({
      path: "jre/lib/modules",
      sha256: "d8195948077e71588585157eea8c83d2024300708b279776c635f9dc92ad84ea",
    }),
  ]),
});

// Keep the Java 21 distribution used by the certified V23 runtime. The upstream
// V23 Windows ZIP ships Java 25, which is not this project's certified baseline.
export const WINDOWS_SUWAYOMI_BUNDLE = Object.freeze({
  ...WINDOWS_JAVA21_ARCHIVE,
  version: "v2.3.2243",
  archiveRequiredFiles: WINDOWS_JAVA21_ARCHIVE.requiredFiles,
  runtimeJar: Object.freeze({
    url: "https://github.com/Suwayomi/Suwayomi-Server/releases/download/v2.3.2243/Suwayomi-Server-v2.3.2243.jar",
    sha256: "821141b32e170d4a02d3cbdfed577ed8f07bd22383ff5f4132ebb5ae40e98dd5",
  }),
  requiredFiles: Object.freeze([
    Object.freeze({
      path: "bin/Suwayomi-Server.jar",
      sha256: "821141b32e170d4a02d3cbdfed577ed8f07bd22383ff5f4132ebb5ae40e98dd5",
    }),
    ...WINDOWS_JAVA21_ARCHIVE.requiredFiles.slice(1),
  ]),
});

async function isNonEmptyFile(filePath) {
  return fsp.stat(filePath).then((entry) => entry.isFile() && entry.size > 0).catch(() => false);
}

export async function hasCompleteWindowsBundle(
  bundleRoot,
  requiredFiles = WINDOWS_SUWAYOMI_BUNDLE.requiredFiles,
) {
  return (await Promise.all(requiredFiles.map(({ path: relativePath, sha256 }) => (
    fileMatchesHash(path.join(bundleRoot, ...relativePath.split("/")), sha256)
  )))).every(Boolean);
}

async function sha256File(filePath) {
  const hash = createHash("sha256");
  await pipeline(fs.createReadStream(filePath), hash);
  return hash.digest("hex");
}

async function fileMatchesHash(filePath, expectedHash) {
  return await isNonEmptyFile(filePath) && await sha256File(filePath) === expectedHash.toLowerCase();
}

function bundlePrefix(zip, requiredFiles) {
  const requiredPaths = requiredFiles.map(({ path: requiredPath }) => requiredPath);
  const matches = requiredPaths.map((requiredPath) => (
    Object.values(zip.files).find((entry) => !entry.dir && entry.name.endsWith(requiredPath))
  ));
  for (let index = 0; index < matches.length; index += 1) {
    if (!matches[index]) throw new Error(`Suwayomi archive is missing ${requiredPaths[index]}`);
  }
  const prefixes = matches.map((entry, index) => entry.name.slice(0, -requiredPaths[index].length));
  if (!prefixes.every((prefix) => prefix === prefixes[0])) {
    throw new Error("Suwayomi archive JAR and Java runtime do not share the same bundle root");
  }
  return prefixes[0];
}

export async function stageWindowsBundleFromArchive({
  bundleRoot,
  archivePath,
  sha256,
  requiredFiles = WINDOWS_JAVA21_ARCHIVE.requiredFiles,
}) {
  const actualHash = await sha256File(archivePath);
  if (actualHash.toLowerCase() !== sha256.toLowerCase()) {
    throw new Error(`Suwayomi archive SHA-256 mismatch: expected ${sha256}, received ${actualHash}`);
  }

  const zip = await JSZip.loadAsync(await fsp.readFile(archivePath));
  const prefix = bundlePrefix(zip, requiredFiles);
  const requiredHashes = new Map(requiredFiles.map((entry) => [entry.path, entry.sha256]));
  let copiedFiles = 0;
  for (const entry of Object.values(zip.files)) {
    if (entry.dir || !entry.name.startsWith(prefix)) continue;
    const relativePath = entry.name.slice(prefix.length);
    if (!relativePath || path.posix.isAbsolute(relativePath) || relativePath.split("/").includes("..")) {
      throw new Error(`Unsafe Suwayomi archive path: ${entry.name}`);
    }
    const destination = path.join(bundleRoot, ...relativePath.split("/"));
    const requiredHash = requiredHashes.get(relativePath);
    if (requiredHash ? await fileMatchesHash(destination, requiredHash) : await isNonEmptyFile(destination)) {
      continue;
    }
    await fsp.mkdir(path.dirname(destination), { recursive: true });
    await fsp.writeFile(destination, await entry.async("nodebuffer"));
    copiedFiles += 1;
  }

  if (!await hasCompleteWindowsBundle(bundleRoot, requiredFiles)) {
    throw new Error("Suwayomi archive staging did not produce bin/Suwayomi-Server.jar and jre/bin/java.exe");
  }
  return { status: "staged", copiedFiles };
}

async function downloadPinnedArchive(url, destination) {
  const response = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(300_000) });
  if (!response.ok || !response.body) {
    throw new Error(`Could not download the pinned Suwayomi bundle (${response.status} ${response.statusText})`);
  }
  await pipeline(Readable.fromWeb(response.body), fs.createWriteStream(destination, { flags: "wx" }));
}

export async function ensureWindowsSuwayomiBundle({
  bundleRoot,
  archivePath,
  artifact = WINDOWS_SUWAYOMI_BUNDLE,
} = {}) {
  if (!bundleRoot) throw new Error("bundleRoot is required");
  if (await hasCompleteWindowsBundle(bundleRoot, artifact.requiredFiles)) {
    await ensureSuwayomiLauncher(bundleRoot);
    return { status: "present", copiedFiles: 0 };
  }

  let temporaryRoot;
  let resolvedArchive = archivePath;
  try {
    let stagedJar;
    if (artifact.runtimeJar) {
      temporaryRoot = await fsp.mkdtemp(path.join(os.tmpdir(), "epigraph-suwayomi-bundle-"));
      stagedJar = path.join(temporaryRoot, "Suwayomi-Server.jar");
      await downloadPinnedArchive(artifact.runtimeJar.url, stagedJar);
      if (!await fileMatchesHash(stagedJar, artifact.runtimeJar.sha256)) {
        throw new Error("Suwayomi runtime JAR SHA-256 mismatch");
      }
    }
    const archiveRequiredFiles = artifact.archiveRequiredFiles ?? artifact.requiredFiles;
    const baseFiles = artifact.runtimeJar
      ? artifact.requiredFiles.filter((entry) => entry.path !== "bin/Suwayomi-Server.jar")
      : archiveRequiredFiles;
    let copiedFiles = 0;
    if (!await hasCompleteWindowsBundle(bundleRoot, baseFiles)) {
      if (!resolvedArchive) {
        temporaryRoot ??= await fsp.mkdtemp(path.join(os.tmpdir(), "epigraph-suwayomi-bundle-"));
        resolvedArchive = path.join(temporaryRoot, "java21-base.zip");
        await downloadPinnedArchive(artifact.url, resolvedArchive);
      }
      const staged = await stageWindowsBundleFromArchive({
        bundleRoot, archivePath: resolvedArchive, sha256: artifact.sha256,
        requiredFiles: archiveRequiredFiles,
      });
      copiedFiles += staged.copiedFiles;
    }
    if (stagedJar) {
      const destination = path.join(bundleRoot, "bin", "Suwayomi-Server.jar");
      const sibling = `${destination}.${path.basename(temporaryRoot)}.new`;
      await fsp.mkdir(path.dirname(destination), { recursive: true });
      try {
        await fsp.copyFile(stagedJar, sibling);
        await fsp.rename(sibling, destination);
        copiedFiles += 1;
      } finally {
        await fsp.rm(sibling, { force: true });
      }
    }
    if (!await hasCompleteWindowsBundle(bundleRoot, artifact.requiredFiles)) {
      throw new Error("Suwayomi bundle did not match the certified runtime and Java hashes");
    }
    await ensureSuwayomiLauncher(bundleRoot);
    return { status: "staged", copiedFiles };
  } finally {
    if (temporaryRoot) await fsp.rm(temporaryRoot, { recursive: true, force: true });
  }
}

const JAVAW_DESCRIPTION = "OpenJDK Platform binary";
const LAUNCHER_DESCRIPTION = "Epigraph Suwayomi";
const PE32_PLUS_MAGIC = 0x20b;
const SECURITY_DIRECTORY_INDEX = 4;

export class LauncherInputError extends Error {
  constructor(message) {
    super(message);
    this.name = "LauncherInputError";
  }
}

function findAllOccurrences(buffer, needle) {
  const positions = [];
  for (let index = buffer.indexOf(needle); index !== -1; index = buffer.indexOf(needle, index + 1)) {
    positions.push(index);
  }
  return positions;
}

// Produces an unsigned copy of a PE32+ javaw.exe with its FileDescription renamed.
// Editing the image invalidates its Authenticode signature, so the signature
// (the certificate table at the end of the file) is removed entirely.
export function patchLauncherImage(input) {
  const fail = (reason) => {
    throw new LauncherInputError(reason);
  };
  if (input.length < 0x40 || input.readUInt16LE(0) !== 0x5a4d) fail("not a PE file (missing MZ header)");
  const peOffset = input.readUInt32LE(0x3c);
  if (peOffset + 24 > input.length || input.readUInt32LE(peOffset) !== 0x00004550) {
    fail("not a PE file (missing PE signature)");
  }
  const optionalOffset = peOffset + 24;
  const optionalSize = input.readUInt16LE(peOffset + 20);
  if (input.readUInt16LE(optionalOffset) !== PE32_PLUS_MAGIC) fail("not PE32+ (optional header magic is not 0x20B)");
  const dataDirectoryCount = input.readUInt32LE(optionalOffset + 108);
  if (dataDirectoryCount <= SECURITY_DIRECTORY_INDEX || optionalOffset + optionalSize > input.length) {
    fail("PE optional header has no certificate table directory");
  }

  const securityEntry = optionalOffset + 112 + SECURITY_DIRECTORY_INDEX * 8;
  const certificateOffset = input.readUInt32LE(securityEntry);
  const certificateSize = input.readUInt32LE(securityEntry + 4);
  if (certificateSize > 0 && (certificateOffset < optionalOffset + optionalSize || certificateOffset + certificateSize !== input.length)) {
    fail("certificate table does not end exactly at end of file");
  }

  const oldDescription = Buffer.from(JAVAW_DESCRIPTION, "utf16le");
  const occurrences = findAllOccurrences(input, oldDescription);
  if (occurrences.length !== 1) {
    fail(`"${JAVAW_DESCRIPTION}" was found ${occurrences.length} times, expected exactly once`);
  }

  const output = Buffer.from(input);
  const replacement = Buffer.alloc(oldDescription.length);
  Buffer.from(LAUNCHER_DESCRIPTION, "utf16le").copy(replacement);
  replacement.copy(output, occurrences[0]);
  output.fill(0, securityEntry, securityEntry + 8);
  output.writeUInt32LE(0, optionalOffset + 64);
  return certificateSize > 0 ? output.subarray(0, certificateOffset) : output;
}

async function removeLauncher(launcher) {
  await fsp.rm(launcher, { force: true }).catch((error) => {
    console.warn(`Could not remove stale Epigraph Suwayomi launcher ${launcher}: ${error.message}`);
  });
}

// Rebuilds jre/bin/epigraph-suwayomi.exe from jre/bin/javaw.exe on every run.
// On unexpected input or failure no launcher is left behind and a warning is printed;
// the Rust side then falls back to javaw.exe.
export async function ensureSuwayomiLauncher(bundleRoot) {
  const javaw = path.join(bundleRoot, "jre", "bin", "javaw.exe");
  const launcher = path.join(bundleRoot, "jre", "bin", "epigraph-suwayomi.exe");
  let patched;
  try {
    patched = patchLauncherImage(await fsp.readFile(javaw));
  } catch (error) {
    await removeLauncher(launcher);
    console.warn(`Epigraph Suwayomi launcher was not created from ${javaw}: ${error.message}. Task Manager will show javaw.exe.`);
    return;
  }

  const sibling = `${launcher}.${randomUUID()}.tmp`;
  try {
    await fsp.writeFile(sibling, patched, { flag: "wx" });
    await fsp.rename(sibling, launcher);
  } catch (error) {
    await fsp.rm(sibling, { force: true }).catch(() => {});
    await removeLauncher(launcher);
    console.warn(`Epigraph Suwayomi launcher could not be written to ${launcher}: ${error.message}. Task Manager will show javaw.exe.`);
  }
}

async function main() {
  if (process.platform !== "win32") {
    process.stdout.write("Skipping Windows Suwayomi preparation on this platform.\n");
    return;
  }
  const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const bundleRoot = path.join(projectRoot, "src-tauri", "binaries", "suwayomi-bundle");
  const result = await ensureWindowsSuwayomiBundle({ bundleRoot });
  process.stdout.write(`Suwayomi ${WINDOWS_SUWAYOMI_BUNDLE.version} bundle ${result.status} (${result.copiedFiles} files copied).\n`);
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
