import * as path from "node:path";
import * as fs from "node:fs";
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
import * as s3 from "aws-cdk-lib/aws-s3";
import * as s3deploy from "aws-cdk-lib/aws-s3-deployment";
import * as apigw from "aws-cdk-lib/aws-apigatewayv2";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import { HttpIamAuthorizer } from "aws-cdk-lib/aws-apigatewayv2-authorizers";
import * as kms from "aws-cdk-lib/aws-kms";
import * as cr from "aws-cdk-lib/custom-resources";
import * as location from "aws-cdk-lib/aws-location";
import * as sns from "aws-cdk-lib/aws-sns";
import * as sfn from "aws-cdk-lib/aws-stepfunctions";
import * as tasks from "aws-cdk-lib/aws-stepfunctions-tasks";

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

    // ---- AWS KMS: signs each phone's 24 h certificate; the hazard Lambda checks every event against it.
    const signingKey = new kms.Key(this, "EventSigningKey", {
      keySpec: kms.KeySpec.ECC_NIST_P256,
      keyUsage: kms.KeyUsage.SIGN_VERIFY,
      description: "FogMitra: signs phone certificates so every warning event can be checked",
      removalPolicy: RemovalPolicy.DESTROY,
      pendingWindow: Duration.days(7),
    });

    const hazardFn = fn("HazardFn", "hazard.ts", { IOT_ENDPOINT: iotEndpoint, KMS_KEY_ID: signingKey.keyId });
    signingKey.grant(hazardFn, "kms:GetPublicKey");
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
    const api = new apigw.HttpApi(this, "Api", {
      corsPreflight: { allowOrigins: ["*"], allowMethods: [apigw.CorsHttpMethod.GET, apigw.CorsHttpMethod.POST, apigw.CorsHttpMethod.DELETE], allowHeaders: ["content-type", "authorization", "x-amz-date", "x-amz-security-token"] },
    });
    api.addRoutes({ path: "/hazards", methods: [apigw.HttpMethod.GET], integration: new HttpLambdaIntegration("HazardsInt", apiFn) });

    // POST /cert: SigV4-signed by the phone's own anonymous identity, so a certificate always names its caller.
    const certFn = fn("CertFn", "cert.ts", { KMS_KEY_ID: signingKey.keyId, POOL_ID: pool.ref });
    signingKey.grant(certFn, "kms:Sign");
    api.addRoutes({ path: "/cert", methods: [apigw.HttpMethod.POST], integration: new HttpLambdaIntegration("CertInt", certFn), authorizer: new HttpIamAuthorizer() });
    unauthRole.addToPolicy(new iam.PolicyStatement({
      actions: ["execute-api:Invoke"],
      resources: [`arn:aws:execute-api:${region}:${account}:${api.apiId}/*/POST/cert`],
    }));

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

    // ---- Emergency lifecycle: Step Functions escalates through contacts by SNS email.
    const alertsTopic = new sns.Topic(this, "ContactAlerts", { displayName: "FogMitra" });
    const notifyFn = fn("NotifyFn", "notify.ts", { TOPIC_ARN: alertsTopic.topicArn, PUBLIC_URL: api.apiEndpoint });
    table.grantWriteData(notifyFn);
    alertsTopic.grantPublish(notifyFn);
    notifyFn.addToRolePolicy(new iam.PolicyStatement({ actions: ["geo-places:ReverseGeocode"], resources: [`arn:aws:geo-places:${region}::provider/default`] }));

    const incidentKey = { pk: tasks.DynamoAttributeValue.fromString(sfn.JsonPath.format("INCIDENT#{}", sfn.JsonPath.stringAt("$.incidentId"))), sk: tasks.DynamoAttributeValue.fromString("META") };
    const record = new tasks.DynamoPutItem(this, "Record incident", {
      table, resultPath: sfn.JsonPath.DISCARD,
      item: {
        ...incidentKey,
        status: tasks.DynamoAttributeValue.fromString("ALERTING"),
        startedAt: tasks.DynamoAttributeValue.fromString(sfn.JsonPath.executionStartTime),
        simulated: tasks.DynamoAttributeValue.booleanFromJsonPath(sfn.JsonPath.stringAt("$.simulated")),
      },
    });
    const setStatus = (id: string, status: string, extra: Record<string, tasks.DynamoAttributeValue> = {}) => new tasks.DynamoUpdateItem(this, id, {
      table, key: incidentKey, resultPath: sfn.JsonPath.DISCARD,
      updateExpression: "SET #s = :s, closedAt = :t" + Object.keys(extra).map((k) => `, ${k} = :${k}`).join(""),
      expressionAttributeNames: { "#s": "status" },
      expressionAttributeValues: { ":s": tasks.DynamoAttributeValue.fromString(status), ":t": tasks.DynamoAttributeValue.fromString(sfn.JsonPath.stateEnteredTime), ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [`:${k}`, v])) },
    });
    const alertContact = new tasks.LambdaInvoke(this, "Email contact, wait for acknowledgement", {
      lambdaFunction: notifyFn,
      integrationPattern: sfn.IntegrationPattern.WAIT_FOR_TASK_TOKEN,
      payload: sfn.TaskInput.fromObject({ taskToken: sfn.JsonPath.taskToken, input: sfn.JsonPath.entirePayload }),
      taskTimeout: sfn.Timeout.duration(Duration.seconds(90)),
      resultPath: "$.ack",
    });
    const nextContact = new sfn.Pass(this, "Next contact", {
      parameters: {
        "incidentId.$": "$.incidentId", "contacts.$": "$.contacts", "count.$": "$.count",
        "index.$": "States.MathAdd($.index, 1)",
        "lat.$": "$.lat", "lon.$": "$.lon", "detectedAt.$": "$.detectedAt", "name.$": "$.name", "simulated.$": "$.simulated",
      },
    });
    const acknowledged = setStatus("Acknowledged", "ACKNOWLEDGED", { ackedBy: tasks.DynamoAttributeValue.fromString(sfn.JsonPath.stringAt("$.ack.ackedBy")) })
      .next(new sfn.Succeed(this, "Contact is on it"));
    const nobody = setStatus("Nobody acknowledged", "UNACKNOWLEDGED").next(new sfn.Succeed(this, "All contacts tried"));
    const more = new sfn.Choice(this, "Contacts left?")
      .when(sfn.Condition.numberLessThanJsonPath("$.index", "$.count"), alertContact.addCatch(nextContact, { errors: ["States.Timeout"], resultPath: sfn.JsonPath.DISCARD }).next(acknowledged))
      .otherwise(nobody);
    nextContact.next(more);
    const lifecycle = new sfn.StateMachine(this, "EmergencyLifecycle", {
      stateMachineName: `${this.stackName}-emergency`,
      definitionBody: sfn.DefinitionBody.fromChainable(record.next(more)),
      timeout: Duration.minutes(30),
      tracingEnabled: true,
      logs: { destination: new logs.LogGroup(this, "LifecycleLogs", { retention: logs.RetentionDays.TWO_WEEKS, removalPolicy: RemovalPolicy.DESTROY }), level: sfn.LogLevel.ERROR },
    });
    lifecycle.grantStartExecution(hazardFn);
    hazardFn.addEnvironment("LIFECYCLE_ARN", lifecycle.stateMachineArn);
    lifecycle.grantTaskResponse(apiFn);
    apiFn.addEnvironment("TOPIC_ARN", alertsTopic.topicArn);
    table.grantReadWriteData(apiFn);
    apiFn.addToRolePolicy(new iam.PolicyStatement({ actions: ["sns:Subscribe", "sns:ListSubscriptionsByTopic"], resources: [alertsTopic.topicArn] }));
    // SNS authorizes these against the topic ARN, not the subscription ARN.
    apiFn.addToRolePolicy(new iam.PolicyStatement({ actions: ["sns:GetSubscriptionAttributes", "sns:SetSubscriptionAttributes", "sns:Unsubscribe"], resources: [alertsTopic.topicArn, `${alertsTopic.topicArn}:*`] }));
    api.addRoutes({ path: "/contacts", methods: [apigw.HttpMethod.POST], integration: new HttpLambdaIntegration("ContactsInt", apiFn) });
    api.addRoutes({ path: "/contacts/{id}", methods: [apigw.HttpMethod.GET, apigw.HttpMethod.DELETE], integration: new HttpLambdaIntegration("ContactInt", apiFn) });
    api.addRoutes({ path: "/ack/{code}", methods: [apigw.HttpMethod.GET], integration: new HttpLambdaIntegration("AckInt", apiFn) });

    // ---- Web app: private S3 bucket served over the API HTTPS domain by a small Lambda.
    // (CloudFront and Amplify Hosting need account verification on new AWS accounts.)
    const site = new s3.Bucket(this, "Site", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      removalPolicy: RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });
    const webFn = fn("WebFn", "web.ts", { SITE_BUCKET: site.bucketName });
    site.grantRead(webFn);
    const webInt = new HttpLambdaIntegration("WebInt", webFn);
    api.addRoutes({ path: "/", methods: [apigw.HttpMethod.GET], integration: webInt });
    api.addRoutes({ path: "/{proxy+}", methods: [apigw.HttpMethod.GET], integration: webInt });
    const webDist = path.join(root, "web/dist");
    const sources = [s3deploy.Source.jsonData("config.json", runtimeConfig)];
    if (fs.existsSync(path.join(webDist, "index.html"))) sources.unshift(s3deploy.Source.asset(webDist, { exclude: ["config.json"] }));
    // download/ holds the Android APK and latest.json, uploaded by scripts/publish-apk.mjs: never pruned by a site deploy.
    new s3deploy.BucketDeployment(this, "DeploySite", { destinationBucket: site, sources, prune: true, exclude: ["download/*"], memoryLimit: 512 });
    new CfnOutput(this, "SiteBucket", { value: site.bucketName });
    new CfnOutput(this, "Url", { value: api.apiEndpoint });
    new CfnOutput(this, "Region", { value: region });
    new CfnOutput(this, "IdentityPoolId", { value: pool.ref });
    new CfnOutput(this, "IotEndpoint", { value: iotEndpoint });
    new CfnOutput(this, "ApiUrl", { value: api.apiEndpoint });
    new CfnOutput(this, "TableName", { value: table.tableName });
    new CfnOutput(this, "LifecycleArn", { value: lifecycle.stateMachineArn });
    new CfnOutput(this, "DlqUrl", { value: dlq.queueUrl });
  }
}
