#!/usr/bin/env node
import { readdir } from "fs/promises";
import { existsSync } from "fs";
import { join, extname } from "path";
import { execSync } from "child_process";

const examplesDir = "examples";
const invalidDir = join(examplesDir, "invalid");
const schemaFile = "schema.json";
// Use the local copy of the ISO/TR 19115-4 schema, if present, rather than fetching it
const mdj = existsSync("mdj.json") ? " mdj.json" : "";

// Validate one file; returns true when validation succeeds
function validates(filePath) {
  try {
    execSync(`node validate.js ${schemaFile} ${filePath}${mdj}`, {
      stdio: "pipe",
      encoding: "utf8",
    });
    return true;
  } catch (error) {
    if (error.status !== 1) throw error; // not a validation failure
    return false;
  }
}

async function runTests() {
  console.log("🧪 Running validation tests...\n");

  try {
    const files = await readdir(examplesDir);
    const jsonFiles = files.filter((file) => extname(file) === ".json");

    if (jsonFiles.length === 0) {
      console.log("⚠️  No JSON files found in examples directory");
      process.exit(1);
    }

    let passed = 0;
    let failed = 0;

    for (const file of jsonFiles) {
      process.stdout.write(`Testing ${file}... `);
      if (validates(join(examplesDir, file))) {
        console.log("✅ PASSED");
        passed++;
      } else {
        console.log("❌ FAILED");
        failed++;
      }
    }

    // Examples in examples/invalid must fail validation
    const invalidFiles = existsSync(invalidDir)
      ? (await readdir(invalidDir)).filter((file) => extname(file) === ".json")
      : [];
    for (const file of invalidFiles) {
      process.stdout.write(`Testing invalid/${file}... `);
      if (validates(join(invalidDir, file))) {
        console.log("❌ FAILED (validated, but should not)");
        failed++;
      } else {
        console.log("✅ PASSED (rejected)");
        passed++;
      }
    }

    console.log("\n" + "=".repeat(50));
    console.log(
      `Total: ${jsonFiles.length + invalidFiles.length} | Passed: ${passed} | Failed: ${failed}`,
    );
    console.log("=".repeat(50));

    if (failed > 0) {
      process.exit(1);
    }
  } catch (error) {
    console.error("Error running tests:", error.message);
    process.exit(1);
  }
}

runTests();
