import * as cdk from 'aws-cdk-lib';
import { ErgoCostSpikeStack } from '../lib/ergo-cost-spike-stack';

const app = new cdk.App();
new ErgoCostSpikeStack(app, 'ErgoCostSpikeExplainer', {
  env: { region: 'us-east-1' },
  // Deploys with your CLI credentials, so no bootstrap stack is needed.
  synthesizer: new cdk.LegacyStackSynthesizer(),
});
