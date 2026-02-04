
import { CognitoIdentityProviderClient, AdminListGroupsForUserCommand } from '@aws-sdk/client-cognito-identity-provider';

const cip = new CognitoIdentityProviderClient({});
const USER_POOL_ID = process.env.USER_POOL_ID!;
const GROUP = process.env.GLOBAL_ADMINS_GROUP || 'global-admins';

export const handler = async (event: any) => {
  try {
    const username = event.userName;
    const res = await cip.send(new AdminListGroupsForUserCommand({
      UserPoolId: USER_POOL_ID,
      Username: username,
    }));
    const isGlobal = (res.Groups || []).some(g => g.GroupName === GROUP);
    event.response = event.response || {};
    event.response.claimsOverrideDetails = event.response.claimsOverrideDetails || {};
    event.response.claimsOverrideDetails.claimsToAddOrOverride = {
      ...(event.response.claimsOverrideDetails.claimsToAddOrOverride || {}),
      global_admin: String(isGlobal),
    };
    return event;
  } catch (e) {
    console.error('preToken error', e);
    return event; // fail-open (no extra claim)
  }
};
