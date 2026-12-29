import * as fs from 'node:fs';
import * as path from 'node:path';
import * as cdk from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as logs from 'aws-cdk-lib/aws-logs';
import { Construct } from 'constructs';

const FUNCTION_NAME = 'ergo-cost-spike-explainer';
const MODEL = 'amazon.ergo-1.0';
const PROFILE = `us.${MODEL}`;
// Regions the US inference profile can route to.
const US_REGIONS = ['us-east-1', 'us-east-2', 'us-west-1', 'us-west-2'];

export class ErgoCostSpikeStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    const logGroup = new logs.LogGroup(this, 'Logs', {
      logGroupName: `/aws/lambda/${FUNCTION_NAME}`,
      retention: logs.RetentionDays.ONE_DAY,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    const profileArn = `arn:aws:bedrock:${this.region}:${this.account}:inference-profile/${PROFILE}`;

    // No managed policies: only the three statements below.
    const role = new iam.Role(this, 'FnRole', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
    });
    role.addToPrincipalPolicy(new iam.PolicyStatement({
      sid: 'WriteOwnLogs',
      actions: ['logs:CreateLogStream', 'logs:PutLogEvents'],
      resources: [logGroup.logGroupArn],
    }));
    role.addToPrincipalPolicy(new iam.PolicyStatement({
      sid: 'InvokeErgoUsProfile',
      actions: ['bedrock:InvokeModel'],
      resources: [profileArn],
    }));
    // The model itself can be invoked only when the call comes through the US profile.
    role.addToPrincipalPolicy(new iam.PolicyStatement({
      sid: 'InvokeErgoInDestinationRegionsViaProfileOnly',
      actions: ['bedrock:InvokeModel'],
      resources: US_REGIONS.map((r) => `arn:aws:bedrock:${r}::foundation-model/${MODEL}`),
      conditions: { StringEquals: { 'bedrock:InferenceProfileArn': profileArn } },
    }));

    // Inline code (4 KB limit) keeps the stack free of assets, so no CDK bootstrap is needed.
    new lambda.Function(this, 'Fn', {
      functionName: FUNCTION_NAME,
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      handler: 'index.handler',
      code: lambda.Code.fromInline(
        fs.readFileSync(path.join(__dirname, '..', 'lambda', 'index.js'), 'utf8'),
      ),
      memorySize: 256,
      timeout: cdk.Duration.seconds(60),
      role,
      logGroup,
      environment: { MODEL_ID: PROFILE },
    });

    cdk.Tags.of(this).add('project', 'ergo-cost-spike-demo');
  }
}
