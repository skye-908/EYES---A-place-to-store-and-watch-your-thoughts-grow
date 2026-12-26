import { describe, expect, it } from 'vitest';
import { clientToUse, ownClient } from '../src/sync/client';

const client = (id: string, secret = `${id}-secret`) => ({ clientId: `${id}.apps.googleusercontent.com`, clientSecret: secret });

describe('the Google client to sign in with', () => {
  it('is the built-in one, unless the user made their own', () => {
    expect(clientToUse(null, client('eyes'))).toEqual(client('eyes'));
    expect(clientToUse(client('mine'), client('eyes'))).toEqual(client('mine'));
    expect(clientToUse(client('mine'), null)).toEqual(client('mine'));
    expect(clientToUse(null, null)).toBeNull();
  });
  it('the built-in one filled in by hand earlier counts as the built-in one, with its present secret', () => {
    expect(ownClient(client('eyes', 'old'), client('eyes', 'new'))).toBeNull();
    expect(clientToUse(client('eyes', 'old'), client('eyes', 'new'))).toEqual(client('eyes', 'new'));
  });
});
