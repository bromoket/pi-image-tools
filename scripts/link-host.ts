/**
 * Pi packages are host-owned peers (never dependencies), so tests and the type-check resolve them from the Pi
 * installation. Links node_modules/@earendil-works/{pi-coding-agent,pi-tui} to it. Host root: $PI_HOST_ROOT
 * (the directory that contains pi-coding-agent and pi-tui), else the bun global install.
 */
import { existsSync, lstatSync, mkdirSync, symlinkSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const root = process.env.PI_HOST_ROOT ?? join(process.env.BUN_INSTALL ?? join(homedir(), ".bun"), "install/global/node_modules/@earendil-works");
const scope = join(import.meta.dir, "..", "node_modules", "@earendil-works");
mkdirSync(scope, { recursive: true });
for (const name of ["pi-coding-agent", "pi-tui"]) {
    const source = join(root, name);
    const link = join(scope, name);
    if (!existsSync(source)) {
        if (existsSync(link)) continue;
        console.error(`link-host: ${source} not found; install Pi (bun add -g @earendil-works/pi-coding-agent) or set PI_HOST_ROOT`);
        process.exit(1);
    }
    if (existsSync(link) || lstatSync(link, { throwIfNoEntry: false })) rmSync(link, { recursive: true, force: true });
    // Junctions need no privilege on Windows; elsewhere a directory symlink.
    symlinkSync(source, link, process.platform === "win32" ? "junction" : "dir");
}
