import {useState, type FormEvent} from 'react';
import {Navigate, useLocation} from 'react-router';
import {Center} from '@astryxdesign/core/Center';
import {Card} from '@astryxdesign/core/Card';
import {VStack} from '@astryxdesign/core/Stack';
import {Heading, Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {Button} from '@astryxdesign/core/Button';
import {Banner} from '@astryxdesign/core/Banner';
import {errorOf} from '@/api/client.ts';
import {useMe, useSignInMethods} from '@/api/queries.ts';
import {useSignIn} from '@/api/mutations.ts';

export default function Login() {
  const {data: me} = useMe();
  const methods = useSignInMethods();
  const signIn = useSignIn();
  const {state} = useLocation();
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [isShaking, setShaking] = useState(false);
  if (me) return <Navigate to={state?.from ?? '/'} replace />;

  const {sso, password: hasPassword} = methods.data ?? {};
  const error = errorOf(signIn, methods);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    signIn.mutate({name, password}, {onError: () => setShaking(true)});
  };
  return (
    <Center height="100dvh">
      <Card width={360} className={isShaking ? 't-shake' : undefined} onAnimationEnd={() => setShaking(false)}>
        <VStack gap={4}>
          <Heading level={1}>Procpulse</Heading>
          {error && <Banner status="error" title={error} />}
          {sso && <Button label="Sign in with SSO" variant="primary" onClick={() => location.assign('/api/oidc/login')} />}
          {hasPassword && (
            <form onSubmit={submit}>
              <VStack gap={4}>
                <TextInput label="Name" htmlName="username" value={name} onChange={setName} />
                <TextInput label="Password" htmlName="password" type="password" value={password} onChange={setPassword} />
                <Button label="Sign in" type="submit" variant={sso ? 'secondary' : 'primary'} isLoading={signIn.isPending} />
              </VStack>
            </form>
          )}
          {methods.data && !sso && !hasPassword && <Text>No users yet. Add one with the user command, or set up SSO.</Text>}
        </VStack>
      </Card>
    </Center>
  );
}
