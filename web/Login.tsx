import {useEffect, useState, type FormEvent} from 'react';
import {Center} from '@astryxdesign/core/Center';
import {Card} from '@astryxdesign/core/Card';
import {VStack} from '@astryxdesign/core/Stack';
import {Heading, Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {Button} from '@astryxdesign/core/Button';
import {Banner} from '@astryxdesign/core/Banner';

export default function Login({onSignedIn}: {onSignedIn: () => void}) {
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [methods, setMethods] = useState<{sso: boolean; password: boolean}>();

  useEffect(() => {
    fetch('/api/auth')
      .then(response => response.json())
      .then(setMethods)
      .catch(() => setError('Cannot reach the Procpulse server'));
  }, []);

  const signIn = async (event: FormEvent) => {
    event.preventDefault();
    const response = await fetch('/api/login', {method: 'POST', body: JSON.stringify({name, password})}).catch(() => null);
    if (response?.ok) return onSignedIn();
    setError(response ? (await response.json()).msg : 'Cannot reach the Procpulse server');
  };

  return (
    <Center height="100dvh">
      <Card width={360}>
        <VStack gap={4}>
          <Heading level={1}>Procpulse</Heading>
          {error && <Banner status="error" title={error} />}
          {methods?.sso && <Button label="Sign in with SSO" variant="primary" onClick={() => location.assign('/api/oidc/login')} />}
          {methods?.password && (
            <form onSubmit={signIn}>
              <VStack gap={4}>
                <TextInput label="Name" htmlName="username" value={name} onChange={setName} />
                <TextInput label="Password" htmlName="password" type="password" value={password} onChange={setPassword} />
                <Button label="Sign in" type="submit" variant={methods.sso ? 'secondary' : 'primary'} />
              </VStack>
            </form>
          )}
          {methods && !methods.sso && !methods.password && <Text>No users yet. Add one with the user command, or set up SSO.</Text>}
        </VStack>
      </Card>
    </Center>
  );
}
