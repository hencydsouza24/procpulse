import {useState, type FormEvent} from 'react';
import {Center} from '@astryxdesign/core/Center';
import {Card} from '@astryxdesign/core/Card';
import {VStack} from '@astryxdesign/core/Stack';
import {Heading} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {Button} from '@astryxdesign/core/Button';
import {Banner} from '@astryxdesign/core/Banner';

export default function Login({onSignedIn}: {onSignedIn: () => void}) {
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  const signIn = async (event: FormEvent) => {
    event.preventDefault();
    const response = await fetch('/api/login', {method: 'POST', body: JSON.stringify({name, password})}).catch(() => null);
    if (response?.ok) return onSignedIn();
    setError(response ? (await response.json()).msg : 'Cannot reach the Procpulse server');
  };

  return (
    <Center height="100dvh">
      <Card width={360}>
        <form onSubmit={signIn}>
          <VStack gap={4}>
            <Heading level={1}>Procpulse</Heading>
            {error && <Banner status="error" title={error} />}
            <TextInput label="Name" htmlName="username" value={name} onChange={setName} />
            <TextInput label="Password" htmlName="password" type="password" value={password} onChange={setPassword} />
            <Button label="Sign in" type="submit" variant="primary" />
          </VStack>
        </form>
      </Card>
    </Center>
  );
}
