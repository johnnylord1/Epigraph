import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import JSZip from "jszip";

import {
  WINDOWS_SUWAYOMI_BUNDLE,
  ensureSuwayomiLauncher,
  ensureWindowsSuwayomiBundle,
  hasCompleteWindowsBundle,
  stageWindowsBundleFromArchive,
} from "./prepare-suwayomi-bundle.mjs";

test("fresh Windows installs bundle an allowlisted runtime with Extension Store support", async () => {
  const manifest = JSON.parse(await fs.readFile(new URL("../src-tauri/resources/suwayomi-compatibility.json", import.meta.url), "utf8"));
  const jar = WINDOWS_SUWAYOMI_BUNDLE.requiredFiles.find(({ path }) => path === "bin/Suwayomi-Server.jar");
  const certified = manifest.allowedVersions.find(({ sha256 }) => sha256 === jar.sha256);
  assert.ok(certified, "The shipped JAR must be allowlisted by exact digest");
  assert.equal(certified.compatibilityProfile, "V23", "First-run repositories require Extension Store support");
  assert.equal(manifest.blockedVersions.some(({ version }) => version === certified.version), false);
});

for (const existingBundle of [false, true]) test(`${existingBundle ? "upgrades" : "creates"} the bundled JAR with certified Java and remains idempotent`, async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "epigraph-suwayomi-upgrade-"));
  const bundleRoot = path.join(root, "bundle");
  try {
    const archive = await fixtureArchive(root);
    if (existingBundle) await stageWindowsBundleFromArchive({ bundleRoot, ...archive });
    const runtimeBytes = Buffer.from("certified-store-capable-jar");
    const runtimeHash = createHash("sha256").update(runtimeBytes).digest("hex");
    const java = archive.requiredFiles[1];
    const artifact = {
      version: "fixture-modern",
      url: "https://example.test/certified-java.zip",
      sha256: archive.sha256,
      archiveRequiredFiles: archive.requiredFiles,
      runtimeJar: { url: "https://example.test/modern.jar", sha256: runtimeHash },
      requiredFiles: [{ path: "bin/Suwayomi-Server.jar", sha256: runtimeHash }, java],
    };
    t.mock.method(globalThis, "fetch", async (url) => {
      assert.equal(url, "https://example.test/modern.jar");
      return new Response(runtimeBytes);
    });
    await ensureWindowsSuwayomiBundle({ bundleRoot, archivePath: archive.archivePath, artifact });
    assert.equal(await fs.readFile(path.join(bundleRoot, "bin/Suwayomi-Server.jar"), "utf8"), "certified-store-capable-jar");
    assert.equal(await fs.readFile(path.join(bundleRoot, "jre/bin/java.exe"), "utf8"), "fixture-java");
    assert.equal(await hasCompleteWindowsBundle(bundleRoot, artifact.requiredFiles), true);
    t.mock.method(globalThis, "fetch", async () => { throw new Error("A complete bundle must not download again"); });
    assert.equal((await ensureWindowsSuwayomiBundle({ bundleRoot, artifact })).status, "present");
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("rejects a replaced runtime JAR before changing the existing bundle", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "epigraph-suwayomi-upgrade-hash-"));
  const bundleRoot = path.join(root, "bundle");
  try {
    const archive = await fixtureArchive(root);
    await stageWindowsBundleFromArchive({ bundleRoot, ...archive });
    const artifact = {
      version: "fixture-modern", url: "https://example.test/java.zip", sha256: archive.sha256,
      archiveRequiredFiles: archive.requiredFiles,
      runtimeJar: { url: "https://example.test/modern.jar", sha256: "0".repeat(64) },
      requiredFiles: [{ path: "bin/Suwayomi-Server.jar", sha256: "0".repeat(64) }, archive.requiredFiles[1]],
    };
    t.mock.method(globalThis, "fetch", async () => new Response("wrong-jar"));
    await assert.rejects(ensureWindowsSuwayomiBundle({ bundleRoot, archivePath: archive.archivePath, artifact }), /runtime JAR SHA-256 mismatch/);
    assert.equal(await fs.readFile(path.join(bundleRoot, "bin/Suwayomi-Server.jar"), "utf8"), "fixture-jar");
    assert.equal(await hasCompleteWindowsBundle(bundleRoot, archive.requiredFiles), true);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("repairs missing Java modules before reporting an upgraded bundle as complete", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "epigraph-suwayomi-java-repair-"));
  const bundleRoot = path.join(root, "bundle");
  try {
    const archive = await fixtureArchive(root);
    await fs.mkdir(path.join(bundleRoot, "jre/bin"), { recursive: true });
    await fs.writeFile(path.join(bundleRoot, "jre/bin/java.exe"), "fixture-java");
    const runtimeBytes = Buffer.from("certified-store-capable-jar");
    const runtimeHash = createHash("sha256").update(runtimeBytes).digest("hex");
    const artifact = {
      version: "fixture-modern", url: "https://example.test/java.zip", sha256: archive.sha256,
      archiveRequiredFiles: archive.requiredFiles,
      runtimeJar: { url: "https://example.test/modern.jar", sha256: runtimeHash },
      requiredFiles: [
        { path: "bin/Suwayomi-Server.jar", sha256: runtimeHash }, archive.requiredFiles[1],
        { path: "jre/lib/modules", sha256: createHash("sha256").update("fixture-modules").digest("hex") },
      ],
    };
    t.mock.method(globalThis, "fetch", async () => new Response(runtimeBytes));
    await ensureWindowsSuwayomiBundle({ bundleRoot, archivePath: archive.archivePath, artifact });
    assert.equal(await fs.readFile(path.join(bundleRoot, "jre/lib/modules"), "utf8"), "fixture-modules");
    assert.equal(await hasCompleteWindowsBundle(bundleRoot, artifact.requiredFiles), true);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

async function fixtureArchive(root, { includeJar = true, includeJava = true } = {}) {
  const zip = new JSZip();
  const prefix = "Suwayomi-Server-v2.1.1867-windows-x64/";
  const jar = "fixture-jar";
  const java = "fixture-java";
  if (includeJar) zip.file(`${prefix}bin/Suwayomi-Server.jar`, jar);
  if (includeJava) zip.file(`${prefix}jre/bin/java.exe`, java);
  zip.file(`${prefix}jre/lib/modules`, "fixture-modules");
  zip.file(`${prefix}jre/conf/security/java.security`, "archive-version");
  const bytes = await zip.generateAsync({ type: "nodebuffer" });
  const archivePath = path.join(root, "suwayomi.zip");
  await fs.writeFile(archivePath, bytes);
  return {
    archivePath,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    requiredFiles: [
      { path: "bin/Suwayomi-Server.jar", sha256: createHash("sha256").update(jar).digest("hex") },
      { path: "jre/bin/java.exe", sha256: createHash("sha256").update(java).digest("hex") },
    ],
  };
}

test("stages a pinned Windows bundle without overwriting tracked runtime files", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "epigraph-suwayomi-stage-"));
  const bundleRoot = path.join(root, "bundle");
  try {
    await fs.mkdir(path.join(bundleRoot, "jre", "conf", "security"), { recursive: true });
    const trackedFile = path.join(bundleRoot, "jre", "conf", "security", "java.security");
    await fs.writeFile(trackedFile, "checkout-version");
    const archive = await fixtureArchive(root);

    const result = await stageWindowsBundleFromArchive({ bundleRoot, ...archive });

    assert.equal(result.status, "staged");
    assert.equal(await fs.readFile(path.join(bundleRoot, "bin", "Suwayomi-Server.jar"), "utf8"), "fixture-jar");
    assert.equal(await fs.readFile(path.join(bundleRoot, "jre", "bin", "java.exe"), "utf8"), "fixture-java");
    assert.equal(await fs.readFile(trackedFile, "utf8"), "checkout-version");
    assert.equal(await hasCompleteWindowsBundle(bundleRoot, archive.requiredFiles), true);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("repairs stale required runtime files while preserving tracked configuration", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "epigraph-suwayomi-repair-"));
  const bundleRoot = path.join(root, "bundle");
  try {
    await fs.mkdir(path.join(bundleRoot, "bin"), { recursive: true });
    await fs.mkdir(path.join(bundleRoot, "jre", "bin"), { recursive: true });
    await fs.writeFile(path.join(bundleRoot, "bin", "Suwayomi-Server.jar"), "stale-jar");
    await fs.writeFile(path.join(bundleRoot, "jre", "bin", "java.exe"), "stale-java");
    const archive = await fixtureArchive(root);

    assert.equal(await hasCompleteWindowsBundle(bundleRoot, archive.requiredFiles), false);
    await stageWindowsBundleFromArchive({ bundleRoot, ...archive });

    assert.equal(await fs.readFile(path.join(bundleRoot, "bin", "Suwayomi-Server.jar"), "utf8"), "fixture-jar");
    assert.equal(await fs.readFile(path.join(bundleRoot, "jre", "bin", "java.exe"), "utf8"), "fixture-java");
    assert.equal(await hasCompleteWindowsBundle(bundleRoot, archive.requiredFiles), true);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("rejects an archive whose SHA-256 does not match the pinned artifact", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "epigraph-suwayomi-hash-"));
  try {
    const archive = await fixtureArchive(root);
    await assert.rejects(
      stageWindowsBundleFromArchive({
        bundleRoot: path.join(root, "bundle"),
        archivePath: archive.archivePath,
        sha256: "0".repeat(64),
      }),
      /SHA-256 mismatch/,
    );
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("rejects an archive without the required JAR and Java runtime", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "epigraph-suwayomi-layout-"));
  try {
    const archive = await fixtureArchive(root, { includeJava: false });
    await assert.rejects(
      stageWindowsBundleFromArchive({ bundleRoot: path.join(root, "bundle"), ...archive }),
      /jre\/bin\/java\.exe/,
    );
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

const JAVAW_DESCRIPTION_BYTES = Buffer.from("OpenJDK Platform binary", "utf16le");

// Minimal PE32+ image: DOS header, PE signature, COFF header, optional header with
// a Security data directory, the FileDescription string at 0x300 and an optional
// certificate table appended at the end of the file.
function syntheticJavaw({ description = "OpenJDK Platform binary", signed = true, fill = 0x90, checksum = 0x12345678 } = {}) {
  const image = Buffer.alloc(0x400, fill);
  const peOffset = 0x40;
  const optionalOffset = peOffset + 24;
  const securityEntry = optionalOffset + 112 + 4 * 8;
  image.write("MZ", 0, "latin1");
  image.writeUInt32LE(peOffset, 0x3c);
  Buffer.from([0x50, 0x45, 0x00, 0x00]).copy(image, peOffset);
  image.writeUInt16LE(0x8664, peOffset + 4);
  image.writeUInt16LE(240, peOffset + 20);
  image.writeUInt16LE(0x20b, optionalOffset);
  image.writeUInt32LE(checksum, optionalOffset + 64);
  image.writeUInt32LE(16, optionalOffset + 108);
  Buffer.from(description, "utf16le").copy(image, 0x300);
  image.fill(0, securityEntry, securityEntry + 8);
  if (!signed) return image;
  const certificate = Buffer.from("SYNTHETIC-CERTIFICATE-TABLE");
  image.writeUInt32LE(image.length, securityEntry);
  image.writeUInt32LE(certificate.length, securityEntry + 4);
  return Buffer.concat([image, certificate]);
}

test("patches javaw into an unsigned Epigraph Suwayomi launcher", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "epigraph-suwayomi-launcher-"));
  const bundleRoot = path.join(root, "bundle");
  try {
    await fs.mkdir(path.join(bundleRoot, "jre", "bin"), { recursive: true });
    await fs.writeFile(path.join(bundleRoot, "jre", "bin", "javaw.exe"), syntheticJavaw());

    await ensureSuwayomiLauncher(bundleRoot);

    const launcher = await fs.readFile(path.join(bundleRoot, "jre", "bin", "epigraph-suwayomi.exe"));
    assert.equal(launcher.length, 0x400, "The certificate table must be truncated away");
    assert.equal(launcher.includes(Buffer.from("SYNTHETIC-CERTIFICATE-TABLE")), false);
    assert.equal(launcher.includes(JAVAW_DESCRIPTION_BYTES), false);
    const expectedDescription = Buffer.alloc(JAVAW_DESCRIPTION_BYTES.length);
    Buffer.from("Epigraph Suwayomi", "utf16le").copy(expectedDescription);
    assert.deepEqual(launcher.subarray(0x300, 0x300 + expectedDescription.length), expectedDescription);
    assert.equal(launcher.readUInt32LE(0x58 + 64), 0, "CheckSum must be zeroed");
    assert.deepEqual(launcher.subarray(0x58 + 112 + 4 * 8, 0x58 + 112 + 5 * 8), Buffer.alloc(8), "Security directory must be zeroed");
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("rebuilding the launcher is idempotent and leaves no temporary files", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "epigraph-suwayomi-idempotent-"));
  const bundleRoot = path.join(root, "bundle");
  const binDirectory = path.join(bundleRoot, "jre", "bin");
  try {
    await fs.mkdir(binDirectory, { recursive: true });
    await fs.writeFile(path.join(binDirectory, "javaw.exe"), syntheticJavaw());

    await ensureSuwayomiLauncher(bundleRoot);
    const first = await fs.readFile(path.join(binDirectory, "epigraph-suwayomi.exe"));
    await ensureSuwayomiLauncher(bundleRoot);
    const second = await fs.readFile(path.join(binDirectory, "epigraph-suwayomi.exe"));

    assert.deepEqual(second, first);
    assert.deepEqual((await fs.readdir(binDirectory)).sort(), ["epigraph-suwayomi.exe", "javaw.exe"]);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("refreshes the launcher after javaw changes", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "epigraph-suwayomi-refresh-"));
  const bundleRoot = path.join(root, "bundle");
  const binDirectory = path.join(bundleRoot, "jre", "bin");
  try {
    await fs.mkdir(binDirectory, { recursive: true });
    await fs.writeFile(path.join(binDirectory, "javaw.exe"), syntheticJavaw({ fill: 0x90 }));
    await ensureSuwayomiLauncher(bundleRoot);
    assert.equal((await fs.readFile(path.join(binDirectory, "epigraph-suwayomi.exe")))[0x200], 0x90);

    await fs.writeFile(path.join(binDirectory, "javaw.exe"), syntheticJavaw({ fill: 0x91, signed: false }));
    await ensureSuwayomiLauncher(bundleRoot);

    const refreshed = await fs.readFile(path.join(binDirectory, "epigraph-suwayomi.exe"));
    assert.equal(refreshed[0x200], 0x91);
    assert.equal(refreshed.includes(Buffer.from("Epigraph Suwayomi", "utf16le")), true);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

for (const [name, javaw] of [
  ["an unexpected description", syntheticJavaw({ description: "Something else" })],
  ["a non-PE file", Buffer.from("not an executable")],
]) test(`removes a stale launcher and warns for ${name}`, async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "epigraph-suwayomi-unexpected-"));
  const bundleRoot = path.join(root, "bundle");
  const launcher = path.join(bundleRoot, "jre", "bin", "epigraph-suwayomi.exe");
  const warn = t.mock.method(console, "warn", () => {});
  try {
    await fs.mkdir(path.dirname(launcher), { recursive: true });
    await fs.writeFile(path.join(bundleRoot, "jre", "bin", "javaw.exe"), javaw);
    await fs.writeFile(launcher, "stale-launcher");

    await ensureSuwayomiLauncher(bundleRoot);

    await assert.rejects(fs.access(launcher), { code: "ENOENT" });
    assert.equal(warn.mock.callCount(), 1);
    assert.match(warn.mock.calls[0].arguments[0], /not created/);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("the present path still creates the launcher", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "epigraph-suwayomi-present-"));
  const bundleRoot = path.join(root, "bundle");
  try {
    const archive = await fixtureArchive(root);
    await stageWindowsBundleFromArchive({ bundleRoot, ...archive });
    await fs.writeFile(path.join(bundleRoot, "jre", "bin", "javaw.exe"), syntheticJavaw());
    t.mock.method(globalThis, "fetch", async () => { throw new Error("A complete bundle must not download again"); });

    const result = await ensureWindowsSuwayomiBundle({ bundleRoot, artifact: { requiredFiles: archive.requiredFiles } });

    assert.equal(result.status, "present");
    const launcher = await fs.readFile(path.join(bundleRoot, "jre", "bin", "epigraph-suwayomi.exe"));
    assert.equal(launcher.includes(Buffer.from("Epigraph Suwayomi", "utf16le")), true);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
