import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';

const LOCK_FILE = path.join(process.cwd(), 'docs', '.git-lock');
const TTL_MS = 5 * 60 * 1000; // 5 min

export async function acquireGitLock(): Promise<boolean> {
  try {
    // O_EXCL = échoue si existe déjà
    const fd = fs.openSync(LOCK_FILE, 'wx');
    fs.writeSync(fd, `${Date.now()}\n${process.pid}\n`);
    fs.closeSync(fd);
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException | undefined)?.code === 'EEXIST') {
      try {
        const content = fs.readFileSync(LOCK_FILE, 'utf-8');
        const [ts] = content.trim().split('\n').map(Number);
        if (Date.now() - ts > TTL_MS) {
          fs.unlinkSync(LOCK_FILE);
          return acquireGitLock();
        }
      } catch {
        // Fichier de lock illisible ou supprimé entre-temps : on abandonne proprement.
      }
    }
    return false;
  }
}

export function releaseGitLock(): void {
  try { fs.unlinkSync(LOCK_FILE); } catch { /* lock déjà libéré ou absent */ }
}

export async function withGitLock<T>(fn: () => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const tryAcquire = async () => {
      if (await acquireGitLock()) {
        try {
          const result = await fn();
          releaseGitLock();
          resolve(result);
        } catch (e) {
          releaseGitLock();
          reject(e);
        }
      } else {
        setTimeout(tryAcquire, 100);
      }
    };
    tryAcquire();
  });
}

// Git commands wrapped with lock
export async function gitAddAll(): Promise<string> {
  return withGitLock(async () => {
    const out = execSync('git add -A', { encoding: 'utf-8', cwd: process.cwd() });
    return out;
  });
}

export async function gitCommit(message: string): Promise<string> {
  return withGitLock(async () => {
    const out = execSync(`git commit -m "${message.replace(/"/g, '\\"')}"`, { encoding: 'utf-8', cwd: process.cwd() });
    return out;
  });
}

export async function gitPush(branch: string = 'phase-2-conception-design'): Promise<string> {
  return withGitLock(async () => {
    const out = execSync(`git push origin ${branch}`, { encoding: 'utf-8', cwd: process.cwd() });
    return out;
  });
}

export async function gitFullCycle(message: string, branch: string = 'phase-2-conception-design'): Promise<void> {
  await gitAddAll();
  await gitCommit(message);
  await gitPush(branch);
}

export async function gitStatus(): Promise<string> {
  return withGitLock(async () => {
    const out = execSync('git status --short', { encoding: 'utf-8', cwd: process.cwd() });
    return out;
  });
}
