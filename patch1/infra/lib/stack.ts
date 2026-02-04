
import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as lambdaNode from 'aws-cdk-lib/aws-lambda-nodejs';
import * as apigw from 'aws-cdk-lib/aws-apigateway';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as path from 'path';

export class PickemStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    // DynamoDB table
    const table = new dynamodb.Table(this, 'PickemTable', {
      partitionKey: { name: 'PK', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'SK', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      pointInTimeRecovery: true,
      stream: dynamodb.StreamViewType.NEW_AND_OLD_IMAGES,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    table.addGlobalSecondaryIndex({
      indexName: 'GSI1', // user -> memberships
      partitionKey: { name: 'GSI1PK', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'GSI1SK', type: dynamodb.AttributeType.STRING },
    });
    table.addGlobalSecondaryIndex({
      indexName: 'GSI2', // invite code -> league
      partitionKey: { name: 'GSI2PK', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'GSI2SK', type: dynamodb.AttributeType.STRING },
    });
    table.addGlobalSecondaryIndex({
      indexName: 'GSI3', // user -> pick
      partitionKey: { name: 'GSI3PK', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'GSI3SK', type: dynamodb.AttributeType.STRING },
    });
    table.addGlobalSecondaryIndex({
      indexName: 'GSI4', // match -> picks
      partitionKey: { name: 'GSI4PK', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'GSI4SK', type: dynamodb.AttributeType.STRING },
    });

    // Cognito user pool
    const userPool = new cognito.UserPool(this, 'UserPool', {
      selfSignUpEnabled: true,
      signInAliases: { email: true },
      standardAttributes: { email: { required: true, mutable: true } },
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    const userPoolClient = new cognito.UserPoolClient(this, 'UserPoolClient', {
      userPool,
      authFlows: { userPassword: true, userSrp: true },
      generateSecret: false,
      oAuth: {
        flows: { authorizationCodeGrant: true },
        callbackUrls: ['http://localhost:3000/api/auth/callback'],
        logoutUrls: ['http://localhost:3000/'],
      },
    });

    new cognito.CfnUserPoolGroup(this, 'GlobalAdminsGroup', {
      groupName: 'global-admins',
      userPoolId: userPool.userPoolId,
      description: 'Users with global admin rights',
    });

    // Pre-Token Generation Lambda to inject global_admin claim
    const preTokenFn = new lambdaNode.NodejsFunction(this, 'PreTokenGenFn', {
      runtime: lambda.Runtime.NODEJS_18_X,
      entry: path.join(__dirname, '../../services/api/src/auth/preTokenGen.ts'),
      handler: 'handler',
      environment: {
        USER_POOL_ID: userPool.userPoolId,
        GLOBAL_ADMINS_GROUP: 'global-admins',
      },
    });

    userPool.addTrigger(cognito.UserPoolOperation.PRE_TOKEN_GENERATION, preTokenFn);

    const lambdaEnv = {
      TABLE_NAME: table.tableName,
      USER_POOL_ID: userPool.userPoolId,
      DEFAULT_LEAGUE_ID: 'ipl-2026',
      DEFAULT_LEAGUE_NAME: 'IPL 2026',
      STREAK_MULTIPLE: '5',
      AWARD_EACH_MULTIPLE: 'true'
    };

    const defaultLambdaProps = {
      runtime: lambda.Runtime.NODEJS_18_X,
      memorySize: 512,
      timeout: cdk.Duration.seconds(30),
      environment: lambdaEnv,
    } as const;

    // API Lambdas
    const leaguesFn = new lambdaNode.NodejsFunction(this, 'LeaguesFn', {
      entry: path.join(__dirname, '../../services/api/src/handlers/leagues.ts'),
      handler: 'handler',
      ...defaultLambdaProps,
    });
    const invitesFn = new lambdaNode.NodejsFunction(this, 'InvitesFn', {
      entry: path.join(__dirname, '../../services/api/src/handlers/invites.ts'),
      handler: 'handler',
      ...defaultLambdaProps,
    });
    const matchesFn = new lambdaNode.NodejsFunction(this, 'MatchesFn', {
      entry: path.join(__dirname, '../../services/api/src/handlers/matches.ts'),
      handler: 'handler',
      ...defaultLambdaProps,
    });
    const picksFn = new lambdaNode.NodejsFunction(this, 'PicksFn', {
      entry: path.join(__dirname, '../../services/api/src/handlers/picks.ts'),
      handler: 'handler',
      ...defaultLambdaProps,
    });
    const leaderboardFn = new lambdaNode.NodejsFunction(this, 'LeaderboardFn', {
      entry: path.join(__dirname, '../../services/api/src/handlers/leaderboard.ts'),
      handler: 'handler',
      ...defaultLambdaProps,
    });
    const meFn = new lambdaNode.NodejsFunction(this, 'MeFn', {
      entry: path.join(__dirname, '../../services/api/src/handlers/me.ts'),
      handler: 'handler',
      ...defaultLambdaProps,
    });

    // Scorer Lambda (Patch 1)
    const scorerFn = new lambdaNode.NodejsFunction(this, 'ScorerFn', {
      entry: path.join(__dirname, '../../services/api/src/handlers/scorer.ts'),
      handler: 'handler',
      ...defaultLambdaProps,
    });

    // Grant table access
    [leaguesFn, invitesFn, matchesFn, picksFn, leaderboardFn, meFn, scorerFn].forEach(fn => table.grantReadWriteData(fn));

    // Allow matchesFn to invoke scorerFn
    scorerFn.grantInvoke(matchesFn);

    // API Gateway
    const api = new apigw.RestApi(this, 'Api', { restApiName: 'CricketPickemApi' });

    const authorizer = new apigw.CognitoUserPoolsAuthorizer(this, 'Authorizer', {
      cognitoUserPools: [userPool],
      identitySource: 'method.request.header.Authorization',
    });

    function addResource(method: string, pathStr: string, fn: lambdaNode.NodejsFunction, auth = true) {
      const parts = pathStr.split('/').filter(Boolean);
      let res: apigw.IResource = api.root;
      for (const p of parts) {
        res = res.getResource(p) || res.addResource(p);
      }
      const integration = new apigw.LambdaIntegration(fn);
      res.addMethod(method, integration, auth ? { authorizer, authorizationType: apigw.AuthorizationType.COGNITO } : undefined);
    }

    // Routes
    addResource('GET', '/v1/me', meFn);

    addResource('GET', '/v1/leagues', leaguesFn);
    addResource('POST', '/v1/leagues', leaguesFn);
    addResource('GET', '/v1/leagues/{leagueId}', leaguesFn);
    addResource('GET', '/v1/leagues/{leagueId}/members', leaguesFn);

    addResource('POST', '/v1/leagues/{leagueId}/invites', invitesFn);
    addResource('GET', '/v1/invites/{code}', invitesFn, false); // public lookup
    addResource('POST', '/v1/invites/{code}/accept', invitesFn);

    addResource('GET', '/v1/leagues/{leagueId}/matches', matchesFn);
    addResource('POST', '/v1/leagues/{leagueId}/matches', matchesFn);
    addResource('PATCH', '/v1/leagues/{leagueId}/matches/{matchId}', matchesFn);
    addResource('POST', '/v1/leagues/{leagueId}/matches/{matchId}/winner', matchesFn);

    addResource('GET', '/v1/leagues/{leagueId}/matches/{matchId}/picks', picksFn); // admin-only endpoint

    addResource('GET', '/v1/me/leagues/{leagueId}/matches/{matchId}/pick', picksFn);
    addResource('POST', '/v1/leagues/{leagueId}/matches/{matchId}/pick', picksFn);

    addResource('GET', '/v1/leagues/{leagueId}/leaderboard', leaderboardFn);

    // Permissions for Cognito list groups in PreToken function
    preTokenFn.addToRolePolicy(new iam.PolicyStatement({
      actions: ['cognito-idp:AdminListGroupsForUser'],
      resources: [userPool.userPoolArn],
    }));

    new cdk.CfnOutput(this, 'ApiUrl', { value: api.url ?? 'unknown' });
    new cdk.CfnOutput(this, 'UserPoolId', { value: userPool.userPoolId });
    new cdk.CfnOutput(this, 'UserPoolClientId', { value: userPoolClient.userPoolClientId });
    new cdk.CfnOutput(this, 'TableName', { value: table.tableName });
  }
}
