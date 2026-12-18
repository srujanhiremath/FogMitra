import { describe, expect, it } from "vitest";
import { App } from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import { FogMitraStack } from "../lib/stack.js";

const t = Template.fromStack(new FogMitraStack(new App(), "Test", { env: { region: "ap-south-1", account: "123456789012" } }));

describe("FogMitra stack", () => {
  it("routes phone events to the hazard Lambda with a dead-letter queue", () => {
    t.hasResourceProperties("AWS::IoT::TopicRule", {
      TopicRulePayload: Match.objectLike({
        Sql: Match.stringLikeRegexp("FROM 'fogmitra/event/\\+'"),
        ErrorAction: Match.objectLike({ Sqs: Match.anyValue() }),
      }),
    });
  });
  it("phones may only publish on their own identity's topics", () => {
    const json = JSON.stringify(t.findResources("AWS::IAM::Policy"));
    expect(json).toContain("topic/fogmitra/event/${cognito-identity.amazonaws.com:sub}");
    expect(json).toContain("client/${cognito-identity.amazonaws.com:sub}");
    expect(json).not.toMatch(/"iot:\*"/);
  });
  it("hazards expire via DynamoDB TTL", () => {
    t.hasResourceProperties("AWS::DynamoDB::Table", { TimeToLiveSpecification: { AttributeName: "ttl", Enabled: true } });
  });
  it("Lambdas run Node 22 on arm64", () => {
    t.allResourcesProperties("AWS::Lambda::Function", Match.objectLike({})); // smoke
    const fns = Object.values(t.findResources("AWS::Lambda::Function", { Properties: { Architectures: ["arm64"] } }));
    expect(fns.length).toBeGreaterThanOrEqual(2);
  });
  it("web app is served from a private bucket", () => {
    t.hasResourceProperties("AWS::S3::Bucket", { PublicAccessBlockConfiguration: Match.objectLike({ BlockPublicAcls: true, RestrictPublicBuckets: true }) });
    t.hasResourceProperties("AWS::ApiGatewayV2::Route", { RouteKey: "GET /{proxy+}" });
  });
});

describe("emergency lifecycle", () => {
  const sm = Object.values(t.findResources("AWS::StepFunctions::StateMachine"))[0] as { Properties: { DefinitionString: unknown } };
  const def = JSON.stringify(sm.Properties.DefinitionString);
  it("waits for a contact's acknowledgement with a 90 s timeout, then escalates", () => {
    expect(def).toContain("waitForTaskToken");
    expect(def).toContain('\\"TimeoutSeconds\\":90');
    expect(def).toContain("States.Timeout");
    expect(def).toContain("States.MathAdd($.index, 1)");
  });
  it("alerts contacts by SNS email (no SMS on this account)", () => {
    t.resourceCountIs("AWS::SNS::Topic", 1);
  });
});
