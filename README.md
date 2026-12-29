# AWS Cost-Spike Explainer with Amazon Ergo

A small FinOps demo on AWS. A fixed rule flags a week-over-week cost spike, then Amazon Ergo 1.0 on Amazon Bedrock explains it in plain language **without claiming a root cause**. It runs as one Node.js Lambda function, deployed with a TypeScript AWS CDK stack.

> **Scope.** This is a learning project, not a production system. All cost data is synthetic. Results come from a handful of runs, not a benchmark. Cost figures are estimates calculated from token counts and published rates, not taken from a bill.

Full write-up: [I Built an AWS Cost-Spike Explainer With Amazon Ergo. Here's What One Run Cost.](https://www.linkedin.com/pulse/i-built-aws-cost-spike-explainer-amazon-ergo-heres-ragu-kfhbe/)

## How it works

```mermaid
flowchart LR
    A[Synthetic weekly costs] --> B[Lambda: detection rule]
    B -->|flagged row as JSON| C[Bedrock Converse API]
    C --> D[Amazon Ergo 1.0<br/>US inference profile]
    D --> E[Facts, hypotheses,<br/>read-only checks]
    B --> F[CloudWatch Logs:<br/>tokens and latency]
```

The code decides **what** is a spike. The model only **explains** it.

### Detection rule

A service is flagged only when spend rises by at least 50% **and** at least $20. This avoids alerts for a tiny service with a large percentage jump, or a large service with normal growth.

| Service | Week 1 | Week 2 | Change | Flagged |
|---|---:|---:|---:|---|
| Amazon CloudWatch | $18 | $64 | +$46 (+255.6%) | **Yes** |
| Amazon EC2 | $42 | $45 | +$3 (+7.1%) | No |
| Amazon S3 | $12 | $13 | +$1 (+8.3%) | No |

### Output contract

The prompt asks for exactly three sections and a fixed closing sentence:

1. Observed facts
2. Possible causes, labeled as hypotheses
3. Up to five prioritized, read-only checks

> This CSV cannot establish the root cause; it only shows that CloudWatch spend increased.

## What gets deployed

The `ErgoCostSpikeExplainer` stack creates four resources:

- Lambda function (Node.js 22, arm64, 256 MB, 60-second timeout)
- IAM role
- IAM policy
- CloudWatch log group with 1-day retention

There is no API, function URL, schedule, VPC or S3 bucket.

## Design decisions

| Decision | Why | Trade-off |
|---|---|---|
| Inline handler and legacy synthesizer | No account-wide CDK bootstrap stack is needed | Uses the AWS SDK built into the Lambda runtime, not a pinned version. The handler must stay under Lambda's 4 KB inline limit |
| Model access only through the US inference profile | The IAM policy checks `bedrock:InferenceProfileArn`, so the model cannot be invoked another way | Tied to the US profile |
| No `toolConfig` in the Converse request | The model cannot act on AWS resources | A person must carry out the checks |
| Two latency measures | Separates end-to-end time from the latency Bedrock reports | Slightly more logging |

## Repository layout

```text
bin/app.ts                     CDK app entry point
lib/ergo-cost-spike-stack.ts   Lambda, IAM role and policy, log group
lambda/index.js                Detection rule, prompt and Converse call
data/weekly-costs.csv          Synthetic cost data
events/event.json              Test event with the same data
test/handler.test.js           Offline tests with a stubbed Bedrock client
```

## Prerequisites

- An AWS sandbox account with Amazon Bedrock access to `us.amazon.ergo-1.0` from `us-east-1`
- Node.js and npm
- AWS credentials configured locally. Never commit them

The US profile keeps requests within `us-east-1`, `us-east-2`, `us-west-1` and `us-west-2`.

## Deploy

This creates billable resources, although one run costs well under one cent.

```bash
npm install
npm test            # offline, no AWS calls
npx cdk diff
npx cdk deploy ErgoCostSpikeExplainer
```

The function reads the synthetic CSV from the test event. Run it from the **Test** tab in the Lambda console, with the contents of `events/event.json`, or use the AWS CLI:

```bash
aws lambda invoke \
  --region us-east-1 \
  --function-name ergo-cost-spike-explainer \
  --cli-binary-format raw-in-base64-out \
  --payload file://events/event.json \
  response.json
```

## Results

Final runs, one each way:

| | Bedrock Workbench | Lambda |
|---|---:|---:|
| Input tokens | 276 | 276 |
| Output tokens | 988 | 948 |
| Bedrock-reported latency | 3,745 ms | 3,206 ms |
| End-to-end latency | n/a | 3,632 ms |
| Estimated inference cost | $0.00356 | $0.00343 |

Rates used (December 2026): $1.10 per 1M input tokens and $3.30 per 1M output tokens. Lambda and logging added about $0.000014 at list price.

**Token use varied a lot between runs.** An earlier pair of runs used the same data and nearly the same prompt, with an earlier version of the handler. They cost more than twice as much:

| Earlier runs | Bedrock playground | Lambda |
|---|---:|---:|
| Input tokens | 266 | 276 |
| Output tokens | 2,328 | 2,458 |
| Estimated inference cost | $0.00798 | $0.00842 |

Budget for the range, not for one lucky run. Check [current Bedrock pricing](https://aws.amazon.com/bedrock/pricing/) before relying on these numbers.

## Lessons learned

- **Safety comes from the design, not the model.** No tools, read-only advice, a narrow IAM policy and a prompt that rules out claiming a root cause.
- **Watch output tokens, not answer length.** The visible answers were about 200 words, yet each run used between 948 and 2,458 output tokens. That suggests reasoning tokens count as output. This is an inference from the numbers, not a documented AWS rule.
- **Use a model to build a checklist, not to declare a cause.** A CSV of costs cannot prove why spend went up.

## Limitations

- Four recorded runs in total, so the latency and token figures are not averages
- Three services and two weeks of synthetic data
- The required closing sentence names CloudWatch, so change the prompt in `lambda/index.js` before using other data
- The CSV parsing is minimal: no quoted fields, and a service with no spend in the previous week is not handled properly
- Not connected to AWS Cost Explorer or Cost and Usage Reports
- No automated evaluation of the model's answers

## Clean up

```bash
npx cdk destroy ErgoCostSpikeExplainer
```

Then check in the CloudFormation console that the stack is gone.

## License

Apache License 2.0. See [LICENSE](LICENSE).

## Author

Ragu Kuppannan · [LinkedIn](https://www.linkedin.com/in/raghukuppannan/) · [GitHub](https://github.com/ragook6)
