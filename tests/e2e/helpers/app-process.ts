import { type ChildProcess, spawn } from "node:child_process";
import { createServer } from "node:net";

/** The built app as its own process, so a test can stop it and start it again on the same data directory. */
export class AppProcess {
  readonly dataDir: string;
  readonly port: number;
  private child: ChildProcess | undefined;

  private constructor(dataDir: string, port: number) {
    this.dataDir = dataDir;
    this.port = port;
  }

  static async create(dataDir: string): Promise<AppProcess> {
    const port = await new Promise<number>((resolve, reject) => {
      const probe = createServer().listen(0, () => {
        const { port } = probe.address() as { port: number };
        probe.close(() => resolve(port));
      });
      probe.on("error", reject);
    });
    return new AppProcess(dataDir, port);
  }

  get url(): string {
    return `http://localhost:${this.port}`;
  }

  async start(env: Record<string, string> = {}): Promise<void> {
    this.child = spawn("node", ["--experimental-strip-types", "src/server/index.ts"], {
      env: { ...process.env, PORT: String(this.port), DATA_DIR: this.dataDir, BASE_URL: this.url, ...env },
      stdio: "inherit",
    });
    for (let i = 0; i < 100; i++) {
      try {
        if ((await fetch(`${this.url}/api/health`)).ok) return;
      } catch {
        /* not up yet */
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error("The app did not become healthy");
  }

  async stop(): Promise<void> {
    const child = this.child;
    if (!child) return;
    this.child = undefined;
    await new Promise<void>((resolve) => {
      child.once("exit", () => resolve());
      child.kill("SIGTERM");
    });
  }

  async restart(): Promise<void> {
    await this.stop();
    await this.start();
  }
}
