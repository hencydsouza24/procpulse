import {useCallback, useEffect, useState} from 'react';
import {Layout, LayoutContent, LayoutHeader} from '@astryxdesign/core/Layout';
import {HStack} from '@astryxdesign/core/Stack';
import {Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import Login from './Login.tsx';
import Overview from './Overview.tsx';
import ProcessDetail from './ProcessDetail.tsx';

function useHash() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const update = () => setHash(location.hash);
    addEventListener('hashchange', update);
    return () => removeEventListener('hashchange', update);
  }, []);
  return hash;
}

export default function App() {
  const [isSignedOut, setSignedOut] = useState(false);
  const signedOut = useCallback(() => setSignedOut(true), []);
  const [, server, id] = /^#\/process\/([^/]+)\/(\d+)$/.exec(useHash()) ?? [];

  if (isSignedOut) return <Login onSignedIn={() => setSignedOut(false)} />;

  const signOut = () => fetch('/api/logout', {method: 'POST'}).then(signedOut);

  return (
    <Layout
      height="fill"
      header={
        <LayoutHeader hasDivider padding={4}>
          <HStack hAlign="between" vAlign="center">
            <Heading level={1}>Procpulse</Heading>
            <Button label="Sign out" variant="ghost" onClick={signOut} />
          </HStack>
        </LayoutHeader>
      }
      content={
        <LayoutContent padding={0}>
          {server ? (
            <ProcessDetail server={decodeURIComponent(server)} id={Number(id)} onSignedOut={signedOut} />
          ) : (
            <Overview onSignedOut={signedOut} />
          )}
        </LayoutContent>
      }
    />
  );
}
