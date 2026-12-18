export interface RuntimeConfig { region: string; identityPoolId: string; iotEndpoint: string; apiUrl: string; mapKey?: string }
let cached: Promise<RuntimeConfig> | null = null;
/** config.json is written by the CDK deployment next to the app, so nothing is hard-coded. */
export function loadConfig(): Promise<RuntimeConfig> {
  cached ??= fetch("/config.json", { cache: "no-store" }).then((r) => {
    if (!r.ok) throw new Error("config.json missing: deploy the stack first");
    return r.json();
  });
  return cached;
}
