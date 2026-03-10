#!/usr/bin/env node

const path = require("path");
const fs = require("fs");
const inquirer = require("inquirer");
const chalk = require("chalk");
const ora = require("ora");

const TARGET_DIRS = ["node_modules", "dist", "build"];

function formatBytes(bytes) {
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return (bytes / Math.pow(1024, i)).toFixed(2) + " " + units[i];
}

function getDirSize(dirPath) {
  let size = 0;
  try {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        size += getDirSize(fullPath);
      } else {
        try {
          size += fs.statSync(fullPath).size;
        } catch {
          // skip inaccessible files
        }
      }
    }
  } catch {
    // skip inaccessible dirs
  }
  return size;
}

function findTargetDirs(rootPath) {
  const results = [];

  function walk(dir) {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;

      const fullPath = path.join(dir, entry.name);

      if (TARGET_DIRS.includes(entry.name)) {
        results.push(fullPath);
        // don't recurse into matched dirs
      } else if (!entry.name.startsWith(".")) {
        walk(fullPath);
      }
    }
  }

  walk(rootPath);
  return results;
}

async function main() {
  const inputPath = process.argv[2];

  if (!inputPath) {
    console.log(chalk.red("Usage: clean <path>"));
    process.exit(1);
  }

  const rootPath = path.resolve(inputPath);

  if (!fs.existsSync(rootPath)) {
    console.log(chalk.red(`Path does not exist: ${rootPath}`));
    process.exit(1);
  }

  const spinner = ora("Scanning for node_modules, dist, and build folders...").start();
  const dirs = findTargetDirs(rootPath);
  spinner.stop();

  if (dirs.length === 0) {
    console.log(chalk.yellow("No node_modules, dist, or build folders found."));
    process.exit(0);
  }

  console.log(chalk.cyan(`\nFound ${dirs.length} folder(s):\n`));

  // Calculate sizes for display
  const sizeSpinner = ora("Calculating folder sizes...").start();
  const choices = dirs.map((dir) => {
    const size = getDirSize(dir);
    const relativePath = path.relative(rootPath, dir);
    const dirName = path.basename(dir);
    const label =
      dirName === "node_modules"
        ? chalk.red(dirName)
        : dirName === "dist"
          ? chalk.blue(dirName)
          : chalk.yellow(dirName);

    return {
      name: `${label} ${chalk.gray(relativePath)} ${chalk.green(`(${formatBytes(size)})`)}`,
      value: dir,
      short: relativePath,
    };
  });
  sizeSpinner.stop();

  const { selected } = await inquirer.prompt([
    {
      type: "checkbox",
      name: "selected",
      message: "Select folders to delete (space to toggle, enter to confirm):",
      choices,
      pageSize: 20,
    },
  ]);

  if (selected.length === 0) {
    console.log(chalk.yellow("\nNo folders selected. Nothing to delete."));
    process.exit(0);
  }

  console.log(chalk.red(`\nAbout to delete ${selected.length} folder(s):`));
  for (const dir of selected) {
    console.log(chalk.red(`  - ${path.relative(rootPath, dir)}`));
  }

  const { confirm } = await inquirer.prompt([
    {
      type: "confirm",
      name: "confirm",
      message: "Are you sure?",
      default: false,
    },
  ]);

  if (!confirm) {
    console.log(chalk.yellow("Aborted."));
    process.exit(0);
  }

  let totalFreed = 0;
  for (const dir of selected) {
    const deleteSpinner = ora(`Deleting ${path.relative(rootPath, dir)}...`).start();
    try {
      const size = getDirSize(dir);
      fs.rmSync(dir, { recursive: true, force: true });
      totalFreed += size;
      deleteSpinner.succeed(`Deleted ${path.relative(rootPath, dir)} ${chalk.green(`(${formatBytes(size)})`)}`);
    } catch (err) {
      deleteSpinner.fail(`Failed to delete ${path.relative(rootPath, dir)}: ${err.message}`);
    }
  }

  console.log(chalk.green(`\nDone! Freed ${formatBytes(totalFreed)} of disk space.`));
}

main();
