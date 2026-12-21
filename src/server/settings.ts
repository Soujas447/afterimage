import { execFile } from "node:child_process";
import { sonarConfigFromEnv } from "../crew/gate.ts";
import { childEnvironment, tirionOptionsFromEnv } from "../crew/tirion.ts";

export interface Probe {
  readonly status: "reachable" | "unreachable";
  readonly detail: string;
}

/** What the settings screen asks of the outside world. Tests replace it. */
export interface SettingsPorts {
  probeTirion(command: string, env: Record<string, string>): Promise<Probe>;
  probeSonar(serverUrl: string): Promise<Probe>;
}

export interface SettingsView {
  /** The public project the gate reads. No token is involved, so there is nothing secret to hide. */
  readonly sonar: {
    readonly serverUrl: string;
    readonly projectKey: string;
    /** Whether repairs may be pushed and opened as pull requests (`AFTERIMAGE_PUBLISH=1`). */
    readonly publish: boolean;
    readonly baseBranch: string;
  };
  readonly tirion: { readonly command: string; readonly extraPath: string | null };
  readonly reachability: { readonly tirion: Probe; readonly sonar: Probe };
}

const PROBE_TIMEOUT_MS = 4000;

function probeTirion(command: string, env: Record<string, string>): Promise<Probe> {
  return new Promise((resolve) => {
    execFile(command, ["--version"], { env, timeout: PROBE_TIMEOUT_MS, windowsHide: true, shell: false }, (error, stdout) => {
      if (error === null) resolve({ status: "reachable", detail: stdout.trim().split("\n")[0] ?? "" });
      else resolve({ status: "unreachable", detail: `${command} did not answer: ${error.message.split("\n")[0] ?? "error"}` });
    });
  });
}

async function probeSonar(serverUrl: string): Promise<Probe> {
  try {
    const response = await fetch(new URL("/api/system/status", serverUrl), { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
    return { status: "reachable", detail: `${serverUrl} answered with HTTP ${response.status}` };
  } catch (error) {
    return { status: "unreachable", detail: `${serverUrl} did not answer: ${error instanceof Error ? error.message : String(error)}` };
  }
}

export const REAL_PORTS: SettingsPorts = { probeTirion, probeSonar };

function sonarView(env: Readonly<Record<string, string | undefined>>): SettingsView["sonar"] {
  const { serverUrl, projectKey, publish, baseBranch } = sonarConfigFromEnv(env);
  return { serverUrl, projectKey, publish, baseBranch };
}

/** Read-only configuration and reachability. */
export async function readSettings(env: Readonly<Record<string, string | undefined>>, ports: SettingsPorts): Promise<SettingsView> {
  const options = tirionOptionsFromEnv(env);
  const command = options.command ?? "tirion";
  const sonar = sonarView(env);
  const tirion = await ports.probeTirion(command, childEnvironment(env, options.extraPath));
  return {
    sonar,
    tirion: { command, extraPath: options.extraPath ?? null },
    reachability: { tirion, sonar: await ports.probeSonar(sonar.serverUrl) },
  };
}
