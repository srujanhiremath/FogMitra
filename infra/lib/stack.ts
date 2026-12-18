import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from "aws-cdk-lib";
import type { Construct } from "constructs";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as iam from "aws-cdk-lib/aws-iam";
import * as iot from "aws-cdk-lib/aws-iot";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as nodejs from "aws-cdk-lib/aws-lambda-nodejs";
import * as logs from "aws-cdk-lib/aws-logs";
import * as sqs from "aws-cdk-lib/aws-sqs";
import * as cognito from "aws-cdk-lib/aws-cognito";
import * as amplify from "aws-cdk-lib/aws-amplify";
import * as apigw from "aws-cdk-lib/aws-apigatewayv2";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import * as cr from "aws-cdk-lib/custom-resources";
import * as location from "aws-cdk-lib/aws-location";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const SUB = "${cognito-identity.amazonaws.com:sub}"; // IAM policy variable, not a JS template

export class FogMitraStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);
    const { region, account } = this;

    // ---- Data: one table. Hazards per map cell (TTL), device pointers, incidents.
    const table = new dynamodb.Table(this, "Table", {
      partitionKey: { name: "pk", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "sk", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: "ttl",
      removalPolicy: RemovalPolicy.DESTROY,
    });

    // ---- IoT data endpoint for this account (looked up at deploy time).
    const endpoint = new cr.AwsCustomResource(this, "IotEndpointLookup", {
      onUpdate: {
        service: "Iot",
        action: "describeEndpoint",
        parameters: { endpointType: "iot:Data-ATS" },
        physicalResourceId: cr.PhysicalResourceId.of("iot-data-ats"),
      },
      policy: cr.AwsCustomResourcePolicy.fromSdkCalls({ resources: cr.AwsCustomResourcePolicy.ANY_RESOURCE }),
      installLatestAwsSdk: false,
    });
    const iotEndpoint = endpoint.getResponseField("endpointAddress");

    // ---- Lambdas
    const fn = (name: string, entry: string, env: Record<string, string>) =>
      new nodejs.NodejsFunction(this, name, {
        entry: path.join(root, "services/src", entry),
        projectRoot: root,
        depsLockFilePath: path.join(root, "package-lock.json"),
        runtime: lambda.Runtime.NODEJS_22_X,
        architecture: lambda.Architecture.ARM_64,
        memorySize: 512, // more memory = more CPU = lower relay latency
        timeout: Duration.seconds(10),
        environment: { TABLE_NAME: table.tableName, ...env },
        bundling: { format: nodejs.OutputFormat.ESM, minify: true, sourceMap: true, target: "node22",
          banner: "import { createRequire } from 'module'; const require = createRequire(import.meta.url);" },
        logGroup: new logs.LogGroup(this, `${name}Logs`, { retention: logs.RetentionDays.TWO_WEEKS, removalPolicy: RemovalPolicy.DESTROY }),
      });

    const hazardFn = fn("HazardFn", "hazard.ts", { IOT_ENDPOINT: iotEndpoint });
    table.grantReadWriteData(hazardFn);
    hazardFn.addToRolePolicy(new iam.PolicyStatement({
      actions: ["iot:Publish"],
      resources: [`arn:aws:iot:${region}:${account}:topic/fogmitra/hazard/*`],
    }));

    // ---- IoT rule: phone events -> hazard Lambda; failures land in a DLQ.
    const dlq = new sqs.Queue(this, "RuleDlq", { retentionPeriod: Duration.days(14) });
    const ruleErrRole = new iam.Role(this, "RuleErrorRole", { assumedBy: new iam.ServicePrincipal("iot.amazonaws.com") });
    dlq.grantSendMessages(ruleErrRole);
    const eventsRule = new iot.CfnTopicRule(this, "EventsRule", {
      topicRulePayload: {
        sql: "SELECT *, topic(3) AS deviceId, timestamp() AS receivedAt FROM 'fogmitra/event/+'",
        awsIotSqlVersion: "2016-03-23",
        ruleDisabled: false,
        actions: [{ lambda: { functionArn: hazardFn.functionArn } }],
        errorAction: { sqs: { queueUrl: dlq.queueUrl, roleArn: ruleErrRole.roleArn } },
      },
    });
    hazardFn.addPermission("IotInvoke", {
      principal: new iam.ServicePrincipal("iot.amazonaws.com"),
      sourceArn: eventsRule.attrArn,
      sourceAccount: account,
    });

    // ---- Anonymous phones: Cognito identity pool, unauthenticated, scoped to their own topics.
    const pool = new cognito.CfnIdentityPool(this, "IdentityPool", { allowUnauthenticatedIdentities: true });
    const unauthRole = new iam.Role(this, "PhoneRole", {
      assumedBy: new iam.FederatedPrincipal("cognito-identity.amazonaws.com", {
        StringEquals: { "cognito-identity.amazonaws.com:aud": pool.ref },
        "ForAnyValue:StringLike": { "cognito-identity.amazonaws.com:amr": "unauthenticated" },
      }, "sts:AssumeRoleWithWebIdentity"),
      description: "FogMitra phones: connect as themselves, publish only their own topics, read hazards",
    });
    const arn = (kind: string, rest: string) => `arn:aws:iot:${region}:${account}:${kind}/${rest}`;
    unauthRole.addToPolicy(new iam.PolicyStatement({ actions: ["iot:Connect"], resources: [arn("client", SUB)] }));
    unauthRole.addToPolicy(new iam.PolicyStatement({
      actions: ["iot:Publish"],
      resources: [arn("topic", `fogmitra/event/${SUB}`), arn("topic", `fogmitra/telemetry/${SUB}`)],
    }));
    unauthRole.addToPolicy(new iam.PolicyStatement({ actions: ["iot:Subscribe"], resources: [arn("topicfilter", "fogmitra/hazard/*")] }));
    unauthRole.addToPolicy(new iam.PolicyStatement({ actions: ["iot:Receive"], resources: [arn("topic", "fogmitra/hazard/*")] }));
    new cognito.CfnIdentityPoolRoleAttachment(this, "PoolRoles", { identityPoolId: pool.ref, roles: { unauthenticated: unauthRole.roleArn } });

    // ---- HTTP API
    const apiFn = fn("ApiFn", "api.ts", {});
    table.grantReadData(apiFn);
    const api = new apigw.HttpApi(this, "Api", {
      corsPreflight: { allowOrigins: ["*"], allowMethods: [apigw.CorsHttpMethod.GET, apigw.CorsHttpMethod.POST], allowHeaders: ["content-type"] },
    });
    api.addRoutes({ path: "/hazards", methods: [apigw.HttpMethod.GET], integration: new HttpLambdaIntegration("HazardsInt", apiFn) });

    // ---- Web app: Amplify Hosting (HTTPS is required for phone motion sensors).
    // Files are uploaded by scripts/deploy-web.mjs (manual deployment, no Git connection).
    const web = new amplify.CfnApp(this, "WebApp", {
      name: "fogmitra",
      platform: "WEB",
      customRules: [{ source: "</^[^.]+$|\\.(?!(css|js|json|svg|png|mp3|webmanifest|map|ico|txt)$)([^.]+$)/>", target: "/index.html", status: "200" }],
    });
    const branch = new amplify.CfnBranch(this, "WebMain", { appId: web.attrAppId, branchName: "main", stage: "PRODUCTION" });

    // ---- Amazon Location Service: map tiles for the web app (browser API key, maps only).
    const mapKey = new location.CfnAPIKey(this, "MapKey", {
      keyName: `${this.stackName}-maps`,
      noExpiry: true,
      restrictions: {
        allowActions: ["geo-maps:GetTile", "geo-maps:GetStaticMap"],
        allowResources: [`arn:aws:geo-maps:${region}::provider/default`],
      },
    });
    const mapKeyValue = new cr.AwsCustomResource(this, "MapKeyValue", {
      onUpdate: {
        service: "Location",
        action: "describeKey",
        parameters: { KeyName: mapKey.keyName },
        physicalResourceId: cr.PhysicalResourceId.of(`${this.stackName}-maps-key`),
      },
      policy: cr.AwsCustomResourcePolicy.fromStatements([new iam.PolicyStatement({ actions: ["geo:DescribeKey"], resources: [mapKey.attrArn] })]),
      installLatestAwsSdk: false,
    });
    mapKeyValue.node.addDependency(mapKey);

    const runtimeConfig = { region, identityPoolId: pool.ref, iotEndpoint, apiUrl: api.apiEndpoint, mapKey: mapKeyValue.getResponseField("Key") };
    new CfnOutput(this, "RuntimeConfig", { value: Stack.of(this).toJsonString(runtimeConfig) });
    new CfnOutput(this, "Url", { value: `https://${branch.branchName}.${web.attrDefaultDomain}` });
    new CfnOutput(this, "AmplifyAppId", { value: web.attrAppId });
    new CfnOutput(this, "Region", { value: region });
    new CfnOutput(this, "IdentityPoolId", { value: pool.ref });
    new CfnOutput(this, "IotEndpoint", { value: iotEndpoint });
    new CfnOutput(this, "ApiUrl", { value: api.apiEndpoint });
    new CfnOutput(this, "TableName", { value: table.tableName });
    new CfnOutput(this, "DlqUrl", { value: dlq.queueUrl });
  }
}
