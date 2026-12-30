import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
// Resume only this workspace's existing loopback database, never initialize or reset it.
const ctl = "node_modules/@embedded-postgres/windows-x64/native/bin/pg_ctl.exe";
const directory = ".cache/catalog-pg";
const url = process.env.DATABASE_URL;
if (
  process.platform === "win32" &&
  url &&
  process.env.DATA_MODE === "directory" &&
  new URL(url).host === "127.0.0.1:55479" &&
  existsSync(directory + "/PG_VERSION") &&
  existsSync(ctl)
) {
  const run = (...args) =>
    spawnSync(ctl, ["-D", directory, ...args], {
      windowsHide: true,
      stdio: "ignore",
    });
  if (
    run("status").status !== 0 &&
    run("-l", ".cache/catalog-pg.log", "-o", "-p 55479 -h 127.0.0.1", "start")
      .status !== 0
  )
    throw Error(
      "Could not resume local PostgreSQL. Check .cache/catalog-pg.log.",
    );
}
