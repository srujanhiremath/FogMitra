// Anonymous AWS credentials for a phone, straight from the Cognito identity pool.
// A new identity per app session: a rotating, anonymous device ID by design.
export interface Creds { identityId: string; accessKeyId: string; secretKey: string; sessionToken: string; expiration: number }

async function call(region: string, target: string, body: unknown) {
  const res = await fetch(`https://cognito-identity.${region}.amazonaws.com/`, {
    method: "POST",
    headers: { "content-type": "application/x-amz-json-1.1", "x-amz-target": `AWSCognitoIdentityService.${target}` },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`Cognito ${target}: ${json.message ?? res.status}`);
  return json;
}

export async function getAnonymousCreds(region: string, identityPoolId: string, identityId?: string): Promise<Creds> {
  const id: string = identityId ?? (await call(region, "GetId", { IdentityPoolId: identityPoolId })).IdentityId;
  const c = (await call(region, "GetCredentialsForIdentity", { IdentityId: id })).Credentials;
  return { identityId: id, accessKeyId: c.AccessKeyId, secretKey: c.SecretKey, sessionToken: c.SessionToken, expiration: c.Expiration * 1000 };
}
