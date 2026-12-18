import { App } from "aws-cdk-lib";
import { FogMitraStack } from "../lib/stack.js";

const app = new App();
new FogMitraStack(app, "FogMitra", {
  env: { region: "ap-south-1", account: process.env.CDK_DEFAULT_ACCOUNT },
  description: "FogMitra: fog pile-up warning relay (Winter Hacks 2026)",
});
